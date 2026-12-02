import { encryptSecret, decryptSecret, likelyBillDocument, isDocumentAttachment, MAX_ATTACHMENT_BYTES, MAIL_SCAN, mailScanSince, mailCandidate, structureFilenames } from './mail-core.mjs';
import { validateMailboxInput, IMAP_PROVIDERS } from './mail-providers.mjs';
import { publicError } from './public-error.mjs';
import { saveMailboxAttachment } from './mail-attachment.mjs';
import { processPaymentMessage } from './payment-sync.mjs';
import { loadUserSuppliers } from './mail-suppliers.mjs';
import { loadPersonalSenders } from './mail-senders.mjs';

async function createClient({provider,email_address,imap_login,refresh_token_enc},plainPassword){
  const {ImapFlow}=await import('imapflow');
  const host=IMAP_PROVIDERS[provider]?.host;
  if(!host)throw publicError('imapDisabled');
  const client=new ImapFlow({
    host,port:993,secure:true,auth:{user:imap_login||email_address,pass:plainPassword??decryptSecret(refresh_token_enc)},
    tls:{rejectUnauthorized:true,serverName:host},
    logger:false,disableAutoIdle:true,connectionTimeout:12000,greetingTimeout:10000,socketTimeout:20000
  });
  // ImapFlow also emits asynchronous socket errors; route them through sync failures.
  client.on('error',()=>{});
  return client;
}

export async function verifyImapCredentials(input){
  const validated=validateMailboxInput(input);
  const client=await createClient(validated,validated.password);
  try{await client.connect();}
  catch{throw publicError('imapLogin');}
  finally{try{await client.logout();}catch{client.close();}}
  return validated;
}

// imapClient e onError: solo per le prove (tests/bollette-email.test.mjs). imapClient sostituisce la
// casella vera; onError riceve l'errore originale, che qui sotto non si salva né si mostra (può contenere
// la password), così una prova che fallisce dice il perché invece del solo messaggio generico.
// Parole delle ricevute di pagamento cercate nel testo dal server IMAP (come la ricerca di Gmail).
const PAYMENT_WORDS=['pagamento ricevuto','pagamento effettuato','pagamento eseguito','pagamento confermato','ricevuta di pagamento','quietanza','payment received','payment confirmation'];
export async function syncImapConnection(admin,connection,{messageLimit=25,docLimit=5,imapClient=null,onError=null}={}){
  let imported=0,scanned=0,skipped=0,payment_candidates=0,payments_confirmed=0;
  let client;
  try{
    const learnedSenders=await loadPersonalSenders(admin,connection.user_id);
    const knownSuppliers=await loadUserSuppliers(admin,connection.user_id);
    client=imapClient||await createClient(connection);
    await client.connect();
    const lock=await client.getMailboxLock('INBOX');
    try{
      // imapflow 2 può rispondere false o undefined se la ricerca non va: nessun messaggio, non un errore.
      const since=mailScanSince(connection);
      const uids=((await client.search({since},{uid:true}))||[]).slice(-MAIL_SCAN.maxListed);
      // Ricevute di pagamento con un oggetto qualsiasi: il server cerca le parole nel testo. Se la casella
      // non sa cercare si va avanti con oggetto e allegati.
      let paid=new Set();
      try{paid=new Set((await client.search({since,or:PAYMENT_WORDS.map(body=>({body}))},{uid:true}))||[]);}catch{}
      const query={envelope:true,size:true,bodyStructure:true};
      const heads=!uids.length?[]:typeof client.fetchAll==='function'?await client.fetchAll(uids,query,{uid:true})
        :await (async()=>{const list=[];for(const uid of uids){const h=await client.fetchOne(uid,query,{uid:true});if(h)list.push({uid,...h});}return list;})();
      const candidates=(heads||[]).filter(h=>h&&h.uid&&h.size<=22*1024*1024&&(paid.has(h.uid)||mailCandidate({subject:h.envelope?.subject,filenames:structureFilenames(h.bodyStructure)})))
        .sort((a,b)=>b.uid-a.uid).slice(0,Math.min(messageLimit,50));
      const validity=String(client.mailbox.uidValidity??'0');
      for(const info of candidates){
        if(imported>=docLimit)break;
        scanned++;
        const uid=info.uid;
        const subject=String(info.envelope?.subject||'').slice(0,240);
        const sender=String(info.envelope?.from?.[0]?.address||'').slice(0,240);
        // If the subject isn't a bill, filenames can still identify an invoice.
        const source=await client.fetchOne(uid,{source:true},{uid:true});
        if(!source?.source){skipped++;continue;}
        const {simpleParser}=await import('mailparser');
        const mail=await simpleParser(source.source,{skipHtmlToText:true,skipTextToHtml:true,skipTextLinks:true});
        const outcome=await processPaymentMessage(admin,connection,{messageId:`${validity}:${uid}`,subject,sender,text:mail.text||mail.html||'',receivedAt:mail.date?.toISOString?.()||new Date().toISOString()});
        if(outcome==='pending')payment_candidates++;
        if(outcome==='auto_confirmed')payments_confirmed++;
        const attachments=mail.attachments||[];
        if(!likelyBillDocument({subject,sender,filenames:attachments.map(a=>a.filename||''),learnedSenders,knownSuppliers,bodyText:mail.text||mail.html||''})){skipped++;continue;}
        for(let i=0;i<attachments.length&&imported<docLimit;i++){
          const a=attachments[i];
          if(!a.filename||!a.content||a.size>MAX_ATTACHMENT_BYTES||!isDocumentAttachment(a.filename)){skipped++;continue;}
          const inserted=await saveMailboxAttachment(admin,connection,{
            messageId:`${validity}:${uid}`,attachmentId:`part-${i}`,filename:a.filename,mimeType:a.contentType||'application/octet-stream',bytes:a.content,
            subject,sender,learnedSenders,receivedAt:mail.date?.toISOString?.()||new Date().toISOString()
          });
          if(inserted)imported++;else skipped++;
        }
      }
    }finally{lock.release();}
    await admin.from('mail_connections').update({status:'active',last_sync_at:new Date().toISOString(),last_error:null}).eq('id',connection.id);
    return {imported,scanned,skipped,payment_candidates,payments_confirmed};
  }catch(cause){
    try{onError?.(cause);}catch{}
    // Never expose upstream auth error bodies, which may contain mailbox credentials.
    const error='Connessione IMAP non riuscita. Controlla la password per app e l’accesso IMAP.';
    await admin.from('mail_connections').update({status:'error',last_error:error}).eq('id',connection.id);
    return {imported,scanned,skipped,payment_candidates,payments_confirmed,error};
  }finally{if(client)try{await client.logout();}catch{client.close();}}
}
export {encryptSecret};
