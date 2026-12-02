import { randomUUID } from 'node:crypto';
import { allowedAttachment, fileSignatureIsValid, safeFileName, MAIL_BUCKET, MAX_ATTACHMENT_BYTES } from './mail-core.mjs';
import { extractBillFields } from './document-import.mjs';
import { pageText } from './pdf-text.mjs';
import { senderHint } from './mail-senders.mjs';

async function quickExtract(buffer,mime) {
  if(mime!=='application/pdf')return null;
  try{
    const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task=pdfjs.getDocument({data:new Uint8Array(buffer),isEvalSupported:false,useSystemFonts:false,disableFontFace:true});
    const doc=await task.promise;
    try{
      const lines=[];
      for(let i=1;i<=Math.min(doc.numPages,3);i++){
        const page=await doc.getPage(i);
        const content=await page.getTextContent();
        // Righe come nel browser (lib/pdf-text.mjs): prima tutta la pagina diventava una riga sola e
        // importo e scadenza si confondevano con le altre cifre della pagina.
        lines.push(pageText(content.items));
        page.cleanup();
      }
      const result=extractBillFields(lines.join('\n'));
      return {supplier:result.supplier,category:result.category,amount:result.amount,due_date:result.due_date,warnings:result.warnings,
        period_start:result.period_start,period_end:result.period_end,consumption_value:result.consumption_value,consumption_unit:result.consumption_unit,pod:result.pod,pdr:result.pdr};
    }finally{await task.destroy();}
  }catch{return null;}
}

export const MAIL_PENDING_BYTES=100*1024*1024;

// All providers share the same safe path, signature checks and duplicate key.
export async function saveMailboxAttachment(admin,connection,{messageId,attachmentId,filename,mimeType,bytes,subject='',sender='',receivedAt=null,senderAuth='unknown',learnedSenders=[]}){
  const file=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes||[]);
  if(file.length>MAX_ATTACHMENT_BYTES)return false;
  const mime=allowedAttachment(filename,mimeType,file.length);
  if(!mime||!fileSignatureIsValid(file,mime))return false;
  const {data:existing,error:existsError}=await admin.from('mail_documents').select('id').eq('connection_id',connection.id).eq('message_id',messageId).eq('attachment_id',attachmentId).maybeSingle();
  if(existsError)throw existsError;
  if(existing)return false;
  // Spazio per le email da controllare: al massimo MAIL_PENDING_BYTES di allegati in attesa per persona
  // (prima nessun limite: 12 caselle × 5 allegati × 15 MB a ogni sincronizzazione manuale).
  const {data:pending,error:pendingError}=await admin.from('mail_documents').select('size_bytes').eq('user_id',connection.user_id).eq('status','pending').limit(1000);
  if(pendingError)throw pendingError;
  if((pending||[]).reduce((sum,d)=>sum+(Number(d.size_bytes)||0),0)+file.length>MAIL_PENDING_BYTES)return false;
  const storagePath=`${connection.user_id}/${randomUUID()}.${mime==='application/pdf'?'pdf':mime==='image/jpeg'?'jpg':mime.split('/')[1]}`;
  const {error:uploadErr}=await admin.storage.from(MAIL_BUCKET).upload(storagePath,file,{contentType:mime,upsert:false});
  if(uploadErr)throw uploadErr;
  let committed=false;
  try{
    const extracted=await quickExtract(file,mime);
    // warnings: chiavi del dizionario; il titolo lo propone il browser nella lingua di chi importa.
    const suggestion=extracted||{supplier:'',category:'Altro',amount:null,due_date:null,warnings:['import.warn.openDocument']};
    const hint=senderHint(learnedSenders,sender,senderAuth);
    if(hint){suggestion.learned_supplier_hint=hint.supplier;suggestion.sender_match=hint.match;}
    // A sender hint must not override a supplier read from the document.
    suggestion.sender_auth=senderAuth;
    const {error}=await admin.from('mail_documents').insert({
      user_id:connection.user_id,connection_id:connection.id,message_id:String(messageId),attachment_id:String(attachmentId),
      filename:safeFileName(filename),mime_type:mime,storage_path:storagePath,size_bytes:file.length,
      subject:String(subject).slice(0,240),sender:String(sender).slice(0,240),received_at:receivedAt||new Date().toISOString(),suggestion
    });
    if(error){if(error.code==='23505')return false;throw error;}
    committed=true;
    return true;
  }finally{
    // Roll back orphaned uploads if insertion fails or a duplicate was detected.
    if(!committed)await admin.storage.from(MAIL_BUCKET).remove([storagePath]);
  }
}
