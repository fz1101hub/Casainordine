// Browser-only document processing. The original file is not uploaded or persisted.
import { todayRome } from './dates.mjs';
import { extractBillFields } from './document-import.mjs';
import { needsOcrRetry, preferOcrText, ocrReadingsDisagree } from './ocr-quality.mjs';
import { appError } from './friendly-error.mjs';
import { preparePhoto } from './image-prepare.js';

// onProgress riceve {key, params}: chiavi del dizionario («ocr.*»), tradotte da chi le mostra.

const MAX_FILE_BYTES=15*1024*1024;
const MAX_PAGES=8;
const OCR_PAGES=5;
const ACCEPTED_IMAGES=new Set(['image/jpeg','image/png','image/webp']);

async function createOcrWorker(onProgress) {
  onProgress({key:'ocr.prepare'});
  const {createWorker}=await import('tesseract.js');
  // File serviti dall'app stessa (copiati da scripts/copy-pdf-worker.mjs): niente CDN esterni.
  return createWorker(['ita','eng'], 1, {workerPath:'/ocr/worker.min.js',corePath:'/ocr/core',langPath:'/ocr/lang',workerBlobURL:false,logger: m=>{
    if(m.status==='recognizing text' && m.progress>0)onProgress({key:'ocr.recognizing',params:{percent:Math.round(m.progress*100)}});
  }});
}
// Testo di una pagina PDF (lib/pdf-text.mjs, lo stesso delle email): esportato anche da qui per le prove.
import { pageText } from './pdf-text.mjs';
export { pageText };
// Rilegge come immagine le pagine indicate e aggiunge il testo trovato; si ferma appena bastano i dati.
async function ocrPdfPages(pdf,candidatePages,text,onProgress,planMode){
  const worker=await createOcrWorker(onProgress);
  try {
    for(const candidate of candidatePages){
      onProgress({key:'ocr.scanningPage',params:{page:candidate.page}});
      const page=await pdf.getPage(candidate.page);
      try{
        const viewport=page.getViewport({scale:1.7});
        const scale=Math.min(1,2200/Math.max(viewport.width,viewport.height));
        const view=scale===1?viewport:page.getViewport({scale:1.7*scale});
        const canvas=document.createElement('canvas');
        canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
        const ctx=canvas.getContext('2d');
        if(!ctx)throw appError('ocr.scanUnsupported');
        try{
          await page.render({canvasContext:ctx,viewport:view,canvas}).promise;
          const r=await worker.recognize(canvas);
          text+='\n'+r.data.text;
        }finally{canvas.width=0;canvas.height=0;}
      }finally{page.cleanup();}
      if(!planMode&&!needsOcrRetry(text,100))break;
    }
    return text;
  }finally{await worker.terminate();}
}

async function readPdf(file, onProgress,planMode=false){
  onProgress({key:'ocr.readingPdf'});
  const pdfjs=await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
  const buffer=new Uint8Array(await file.arrayBuffer());
  if(new TextDecoder('ascii').decode(buffer.slice(0,5))!=='%PDF-')throw appError('ocr.notPdf');
  const loading=pdfjs.getDocument({data:buffer,isEvalSupported:false});
  const pdf=await loading.promise;
  try {
    const pages=Math.min(pdf.numPages,MAX_PAGES), extracted=[];
    for(let n=1;n<=pages;n++){
      onProgress({key:'ocr.readingPage',params:{page:n,pages}});
      const page=await pdf.getPage(n);
      const content=await page.getTextContent();
      extracted.push(pageText(content.items));
      page.cleanup();
    }
    let text=extracted.join('\n');
    // L'OCR serve solo alle pagine scansionate o a un testo illeggibile: una ricevuta o uno scontrino
    // in PDF non hanno una scadenza, ma rileggerli come immagine non aggiungerebbe nulla.
    const thin=extracted.some(s=>s.replace(/\s/g,'').length<40);
    const unreadable=(text.match(/\p{L}{3,}/gu)||[]).length<8;
    if((needsOcrRetry(text,100)&&(thin||unreadable))||(planMode&&thin)){
      // Mixed PDFs can contain real text and scanned image-only pages.
      // Prioritise pages with little selectable text and stop when key fields are found.
      const candidatePages=extracted.map((content,i)=>({page:i+1,length:content.replace(/\s/g,'').length}))
        .sort((a,b)=>a.length-b.length).slice(0,OCR_PAGES);
      // L'OCR è un aiuto in più: se non parte, vale il testo già letto dal PDF.
      try{text=await ocrPdfPages(pdf,candidatePages,text,onProgress,planMode);}
      catch(error){if(!text.replace(/\s/g,''))throw error;}
    }
    return {text,partial:pdf.numPages>MAX_PAGES};
  }finally{await loading.destroy();}
}

// Media locale dell'immagine (circa 1/16 della misura), riportata alla misura piena; null se il
// browser non lo permette (allora si usa il bianco, come prima).
function estimateBackground(canvas){
  try{
    let current=canvas;
    for(let step=0;step<4&&current.width>8&&current.height>8;step++){
      const half=document.createElement('canvas');
      half.width=Math.max(1,Math.round(current.width/2));half.height=Math.max(1,Math.round(current.height/2));
      const h=half.getContext('2d');h.imageSmoothingEnabled=true;h.drawImage(current,0,0,half.width,half.height);
      if(current!==canvas){current.width=0;current.height=0;}
      current=half;
    }
    const full=document.createElement('canvas');full.width=canvas.width;full.height=canvas.height;
    const f=full.getContext('2d',{willReadFrequently:true});f.imageSmoothingEnabled=true;f.drawImage(current,0,0,full.width,full.height);
    const data=f.getImageData(0,0,full.width,full.height).data;
    current.width=0;current.height=0;full.width=0;full.height=0;
    return data;
  }catch{return null;}
}
async function preprocessImage(file){
  // All image handling is local to the browser. Mild grayscale/contrast boosts
  // faded screenshots; keep the original OCR output if it extracts more fields.
  const bitmap=await createImageBitmap(file);
  try{
    const factor=Math.min(2,2400/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*factor));
    canvas.height=Math.max(1,Math.round(bitmap.height*factor));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)throw appError('ocr.scanUnsupported');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    // Sfondo uniforme: nelle foto con un'ombra (mano, telefono, luce di lato) la lettura vedeva solo
    // la parte chiara del foglio e non trovava importo né scadenza (tests/bollette-foto.test.mjs).
    // Lo sfondo si stima rimpicciolendo l'immagine a metà più volte (ogni passo fa la media di 2×2
    // pixel, così il testo sparisce) e riportandola alla misura; poi ogni pixel si divide per lo sfondo.
    const background=estimateBackground(canvas);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    for(let i=0;i<pixels.data.length;i+=4){
      const v=0.299*pixels.data[i]+0.587*pixels.data[i+1]+0.114*pixels.data[i+2];
      const b=background?0.299*background[i]+0.587*background[i+1]+0.114*background[i+2]:255;
      const flat=Math.min(255,v/Math.max(b,1)*235);
      const contrast=Math.max(0,Math.min(255,(flat-128)*1.28+128));
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=contrast;
    }
    ctx.putImageData(pixels,0,0);
    return canvas;
  }finally{bitmap.close();}
}

// enough e prefer: quando basta la prima lettura e quale tenere. Di solito contano i campi di una bolletta.
async function readImage(file,onProgress,{enough=read=>!needsOcrRetry(read.text,read.confidence),prefer=preferOcrText}={}){
  const worker=await createOcrWorker(onProgress);
  try{
    onProgress({key:'ocr.photo'});
    const first=await worker.recognize(file);
    let selected={text:first.data.text,confidence:first.data.confidence},disagree=false;
    if(!enough(selected)){
      try{
        onProgress({key:'ocr.retry'});
        const canvas=await preprocessImage(file);
        try{
          const retry=await worker.recognize(canvas);
          const second={text:retry.data.text,confidence:retry.data.confidence};
          disagree=ocrReadingsDisagree(selected,second);
          selected=prefer(selected,second);
        }finally{canvas.width=0;canvas.height=0;}
      }catch{ /* Still use the original OCR result on unsupported browsers. */ }
    }
    // Foto molto piccola (lato lungo sotto i 1000 pixel, per esempio una miniatura o un'immagine
    // ricompressa): le cifre si confondono (6 e 8, 5 e 3) anche quando la lettura sembra sicura,
    // quindi si avvisa sempre di ricontrollare (scripts/prove-foto.mjs).
    let small=false;
    try{const bitmap=await createImageBitmap(file);small=Math.max(bitmap.width,bitmap.height)<1000;bitmap.close();}catch{}
    return {text:selected.text,partial:false,ocrConfidence:selected.confidence,ocrDisagree:disagree||small};
  }finally{await worker.terminate();}
}

export async function readBillDocument(file,onProgress=()=>{}) {
  if(!file || !file.size)throw appError('ocr.emptyFile');
  // Foto HEIC dell'iPhone o molto pesanti: prima in JPEG di dimensioni ragionevoli.
  file=(await preparePhoto(file,{onProgress})).file;
  if(file.size>MAX_FILE_BYTES)throw appError('ocr.tooLarge');
  const extension=(file.name.split('.').pop()||'').toLowerCase();
  const isPdf=file.type==='application/pdf'||(extension==='pdf' && !file.type);
  const isImage=ACCEPTED_IMAGES.has(file.type)||(!file.type && ['jpg','jpeg','png','webp'].includes(extension));
  if(!isPdf&&!isImage)throw appError('ocr.unsupported');
  const {text,partial,ocrConfidence,ocrDisagree}=isPdf?await readPdf(file,onProgress):await readImage(file,onProgress);
  const details=extractBillFields(text);
  // Il testo letto resta nel browser: serve all'acquisizione unica per proporre la destinazione.
  details.text=String(text||'').slice(0,20000);
  if(partial)details.warnings.unshift('import.pdfTruncated');
  // Lettura poco chiara, o due letture della foto con importo o scadenza diversi: si avvisa.
  if((Number.isFinite(ocrConfidence)&&ocrConfidence<45)||ocrDisagree)details.warnings.unshift('import.warn.lowConfidence');
  onProgress({key:'ocr.ready'});
  return details;
}

// L'impronta del file è in lib/document-upload.mjs (la usa anche l'archivio): qui resta per chi la importa da qui.
export { documentFingerprint } from './document-upload.mjs';

// Uno scontrino (lib/receipt.mjs): negozio, giorno e totale. Si rilegge con lo sfondo uniforme solo se manca qualcosa.
export async function readReceiptDocument(file,onProgress=()=>{}){
  if(!file||!file.size)throw appError('ocr.emptyFile');
  const {parseReceipt,receiptScore}=await import('./receipt.mjs'),today=todayRome(),score=read=>receiptScore(parseReceipt(read.text,{today}));
  file=(await preparePhoto(file,{onProgress})).file;
  if(file.size>MAX_FILE_BYTES)throw appError('ocr.tooLarge');
  const ext=(file.name.split('.').pop()||'').toLowerCase(),pdf=file.type==='application/pdf'||(ext==='pdf'&&!file.type);
  if(!pdf&&!ACCEPTED_IMAGES.has(file.type)&&!(!file.type&&['jpg','jpeg','png','webp'].includes(ext)))throw appError('ocr.unsupported');
  const {text}=pdf?await readPdf(file,onProgress):await readImage(file,onProgress,{enough:read=>score(read)===6,prefer:(a,b)=>score(b)>score(a)?b:a});
  return parseReceipt(text,{today});
}

// Una pagina di testo qualunque (i compiti, lib/homework-sheet.mjs, giro 24): { text, picture, poor }. score(testo) dice quanto si è capito:
// fra due letture vale quella che ne dà di più. picture è la foto pronta da mostrare accanto; poor: si è letto poco, per esempio una
// pagina scritta a mano.
export async function readTextPage(file,onProgress=()=>{},score=text=>text.length){
  if(!file||!file.size)throw appError('ocr.emptyFile');
  file=(await preparePhoto(file,{onProgress})).file;
  if(file.size>MAX_FILE_BYTES)throw appError('ocr.tooLarge');
  const ext=(file.name.split('.').pop()||'').toLowerCase(),pdf=file.type==='application/pdf'||(ext==='pdf'&&!file.type);
  if(!pdf&&!ACCEPTED_IMAGES.has(file.type)&&!(!file.type&&['jpg','jpeg','png','webp'].includes(ext)))throw appError('ocr.unsupported');
  if(pdf){const {text}=await readPdf(file,onProgress);return {text,picture:null,poor:false};}
  const read=await readImage(file,onProgress,{enough:r=>r.confidence>=72&&score(r.text)>0,prefer:(a,b)=>(score(b.text)-score(a.text)||b.confidence-a.confidence)>0?b:a});
  return {text:read.text,picture:file,poor:read.ocrConfidence<60};
}

// Reading rate plans is also local-only. No source PDF/image is uploaded.
export async function readRatePlanDocument(file,onProgress=()=>{}){
  if(!file||!file.size)throw appError('ocr.emptyFile');
  file=(await preparePhoto(file,{onProgress})).file;
  if(file.size>MAX_FILE_BYTES)throw appError('ocr.tooLarge');
  const ext=(file.name.split('.').pop()||'').toLowerCase();
  const pdf=file.type==='application/pdf'||ext==='pdf';
  if(!pdf&&!ACCEPTED_IMAGES.has(file.type)&&!['jpg','jpeg','png','webp'].includes(ext))throw appError('ocr.unsupported');
  const data=pdf?await readPdf(file,onProgress,true):await readImage(file,onProgress);
  return {text:data.text,partial:data.partial,ocrConfidence:data.ocrConfidence};
}

// Il foglio dei turni (lib/roster-sheet.mjs, giro 21): un PDF con il testo si legge dalle parole; una foto o una scansione una casella
// alla volta. Restituisce { title, rows, cells(i), picture(i), close() }: le caselle si leggono solo per la riga scelta, quindi il
// lettore resta aperto finché non si chiama close. rows vuoto: niente tabella. Anche qui niente esce dal dispositivo.
const SHEET_WIDTH=2600;
function grayOf(source,width,height){
  const scale=Math.min(1,SHEET_WIDTH/Math.max(width,height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw appError('ocr.scanUnsupported');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingQuality='high';ctx.drawImage(source,0,0,canvas.width,canvas.height);
  const {data}=ctx.getImageData(0,0,canvas.width,canvas.height),out=new Uint8ClampedArray(canvas.width*canvas.height);for(let i=0,k=0;i<data.length;i+=4,k++)out[k]=0.299*data[i]+0.587*data[i+1]+0.114*data[i+2];
  const image={data:out,width:canvas.width,height:canvas.height};canvas.width=0;canvas.height=0;return image;
}
function canvasOf({data,width,height}){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(width,height);
  for(let i=0,k=0;k<data.length;i+=4,k++){pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=data[k];pixels.data[i+3]=255;}
  ctx.putImageData(pixels,0,0);return canvas;
}
async function sheetFromImage(gray,onProgress){
  const {tableFromPhoto,gridFromWords}=await import('./roster-sheet.mjs'),worker=await createOcrWorker(()=>{});onProgress({key:'roster.sheet.finding'});
  let now='';const read=async(image,{chars='',line=false,block=false}={})=>{
    const mode=block?'6':line?'7':'8',key=mode+chars;if(key!==now){await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:chars});now=key;}
    const canvas=canvasOf(image);try{return (await worker.recognize(canvas)).data.text.trim();}finally{canvas.width=0;canvas.height=0;}
  };
  try{
    const table=await tableFromPhoto(gray,read,{onStep:(done,total)=>onProgress({key:'roster.sheet.names',params:{done:done+1,total}})});
    if(table)return {...table,picture:i=>{const canvas=canvasOf(table.picture(i));try{return canvas.toDataURL('image/png');}finally{canvas.width=0;canvas.height=0;}},close:()=>worker.terminate()};
    // Senza righe disegnate: le parole con la loro posizione, come in un PDF.
    await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:''});const canvas=canvasOf(gray);
    const {data}=await worker.recognize(canvas,{},{blocks:true,text:true});canvas.width=0;canvas.height=0;await worker.terminate();
    const words=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words.map(w=>({text:w.text,x0:w.bbox.x0,x1:w.bbox.x1,y:(l.bbox.y0+l.bbox.y1)/2,h:w.bbox.y1-w.bbox.y0})))));
    const grid=gridFromWords(words);return {title:data.text,rows:grid?.rows||[],cells:async i=>grid.rows[i].cells,picture:()=>'',close:()=>{}};
  }catch(error){await worker.terminate().catch(()=>{});throw error;}
}
export async function readRosterSheet(file,onProgress=()=>{}){
  if(!file||!file.size)throw appError('ocr.emptyFile');
  file=(await preparePhoto(file,{onProgress})).file;
  if(file.size>MAX_FILE_BYTES)throw appError('ocr.tooLarge');
  const ext=(file.name.split('.').pop()||'').toLowerCase(),isPdf=file.type==='application/pdf'||(ext==='pdf'&&!file.type);
  if(!isPdf&&!ACCEPTED_IMAGES.has(file.type)&&!(!file.type&&['jpg','jpeg','png','webp'].includes(ext)))throw appError('ocr.unsupported');
  if(!isPdf){const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});let gray;try{gray=grayOf(bitmap,bitmap.width,bitmap.height);}finally{bitmap.close();}return sheetFromImage(gray,onProgress);}
  onProgress({key:'ocr.readingPdf'});
  const [pdfjs,{gridFromWords}]=await Promise.all([import('pdfjs-dist'),import('./roster-sheet.mjs')]);pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
  const buffer=new Uint8Array(await file.arrayBuffer());if(new TextDecoder('ascii').decode(buffer.slice(0,5))!=='%PDF-')throw appError('ocr.notPdf');
  const loading=pdfjs.getDocument({data:buffer,isEvalSupported:false}),pdf=await loading.promise;
  try{
    const all=[];let title='';
    for(let n=1;n<=Math.min(pdf.numPages,MAX_PAGES);n++){
      const page=await pdf.getPage(n),view=page.getViewport({scale:1}),{items}=await page.getTextContent(),words=[];
      for(const item of items){
        const text=item.str||'';if(!text.trim())continue;const [a,b,,,x,y]=pdfjs.Util.transform(view.transform,item.transform),h=Math.hypot(item.transform[2],item.transform[3]);if(Math.abs(b)>Math.abs(a))continue;
        // Più parole in una voce: ognuna al suo posto, in proporzione.
        for(const m of text.matchAll(/\S+/g))words.push({text:m[0],x0:x+item.width*m.index/text.length,x1:x+item.width*(m.index+m[0].length)/text.length,y,h});
      }
      title+=' '+words.slice(0,60).map(w=>w.text).join(' ');const grid=gridFromWords(words);if(grid)all.push(...grid.rows);page.cleanup();
    }
    if(all.length)return {title,rows:all,cells:async i=>all[i].cells,picture:()=>'',close:()=>{}};
    // Una scansione dentro un PDF: la prima pagina come immagine.
    const page=await pdf.getPage(1),base=page.getViewport({scale:1}),view=page.getViewport({scale:SHEET_WIDTH/Math.max(base.width,base.height)}),canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
    await page.render({canvasContext:canvas.getContext('2d'),viewport:view,canvas}).promise;const gray=grayOf(canvas,canvas.width,canvas.height);canvas.width=0;canvas.height=0;return await sheetFromImage(gray,onProgress);
  }finally{await loading.destroy();}
}
// L'orario delle lezioni (lib/lesson-sheet.mjs, giro 23): { pages: [{ title, read(known), picture() }], close() }. Un PDF può avere una
// pagina per classe: si legge solo quella scelta. read restituisce { items, times } oppure null. Anche qui niente esce dal dispositivo.
const TIMETABLE_PAGES=60;
const wordsIn=data=>(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words.map(w=>({text:w.text,x0:w.bbox.x0,x1:w.bbox.x1,y:(l.bbox.y0+l.bbox.y1)/2,h:w.bbox.y1-w.bbox.y0})))));
async function timetableFromImage(gray,known,onProgress){
  const [sheet,image,worker]=await Promise.all([import('./lesson-sheet.mjs'),import('./sheet-image.mjs'),createOcrWorker(()=>{})]);onProgress({key:'lessons.sheet.finding'});
  const recognise=async(picture,mode,options)=>{await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:''});const canvas=canvasOf(picture);try{return (await worker.recognize(canvas,{},options)).data;}finally{canvas.width=0;canvas.height=0;}};
  try{
    // Una foto fatta di lato si gira: vale solo se nella prima riga o nella prima colonna si leggono i giorni.
    for(const turn of [null,true,false]){
      const flat=image.straighten(turn===null?gray:image.quarter(gray,turn)),grid=flat&&image.findGrid(flat);if(!grid)continue;
      const box=async c=>{if(c.lines)return;const picture=image.boxImage(flat,c.x,c.y);c.lines=picture?(await recognise(picture,'6')).text.split('\n').map(t=>t.trim()).filter(Boolean):[];};
      const head=grid.cells.filter(c=>c.r0<3||c.c0<2);for(const c of head)await box(c);
      const days=pick=>{const lines=new Map();for(const c of head){const n=c.lines.join(' ').split(/\s+/).map(w=>sheet.weekdayWord(w,{short:true})).find(Boolean);if(n)lines.set(c[pick],new Set([...(lines.get(c[pick])||[]),n]));}return Math.max(0,...[...lines.values()].map(s=>s.size));};if(Math.max(days('r0'),days('c0'))<3)continue;
      const rest=grid.cells.filter(c=>!c.lines);for(const [i,c] of rest.entries()){onProgress({key:'lessons.sheet.cells',params:{done:i+1,total:rest.length}});await box(c);}
      const found=sheet.lessonsFromCells(grid.cells,known);if(found)return {...found,flat};
    }
    // Senza righe disegnate, o un elenco: le parole con la loro posizione.
    const data=await recognise(gray,'6',{blocks:true,text:true}),found=sheet.lessonsFromWords(wordsIn(data),known)||sheet.lessonsFromText(data.text,known);return found?{...found,flat:gray}:null;
  }finally{await worker.terminate().catch(()=>{});}
}
const pictureOf=gray=>{const canvas=canvasOf(gray),small=document.createElement('canvas'),scale=Math.min(1,1400/gray.width);small.width=Math.round(gray.width*scale);small.height=Math.round(gray.height*scale);const ctx=small.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(canvas,0,0,small.width,small.height);const url=small.toDataURL('image/jpeg',0.8);canvas.width=0;small.width=0;return url;};
export async function openTimetable(file,onProgress=()=>{}){
  if(!file||!file.size)throw appError('ocr.emptyFile');
  file=(await preparePhoto(file,{onProgress})).file;
  if(file.size>MAX_FILE_BYTES)throw appError('ocr.tooLarge');
  const ext=(file.name.split('.').pop()||'').toLowerCase(),isPdf=file.type==='application/pdf'||(ext==='pdf'&&!file.type);
  if(!isPdf&&!ACCEPTED_IMAGES.has(file.type)&&!(!file.type&&['jpg','jpeg','png','webp'].includes(ext)))throw appError('ocr.unsupported');
  if(!isPdf){
    const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});let gray,shown=null;try{gray=grayOf(bitmap,bitmap.width,bitmap.height);}finally{bitmap.close();}
    return {pages:[{title:'',read:async(known,step=onProgress)=>{const found=await timetableFromImage(gray,known,step);shown=found?.flat||gray;return found;},picture:()=>pictureOf(shown||gray)}],close:()=>{}};
  }
  onProgress({key:'ocr.readingPdf'});
  const [pdfjs,sheet,image]=await Promise.all([import('pdfjs-dist'),import('./lesson-sheet.mjs'),import('./sheet-image.mjs')]);pdfjs.GlobalWorkerOptions.workerSrc='/pdf.worker.min.mjs';
  const buffer=new Uint8Array(await file.arrayBuffer());if(new TextDecoder('ascii').decode(buffer.slice(0,5))!=='%PDF-')throw appError('ocr.notPdf');
  const loading=pdfjs.getDocument({data:buffer,isEvalSupported:false}),pdf=await loading.promise,pages=[];
  const render=async page=>{const base=page.getViewport({scale:1}),scale=SHEET_WIDTH/Math.max(base.width,base.height),view=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);await page.render({canvasContext:canvas.getContext('2d'),viewport:view,canvas}).promise;const gray=grayOf(canvas,canvas.width,canvas.height);canvas.width=0;canvas.height=0;return {gray,scale:gray.width/base.width};};
  try{
    for(let n=1;n<=Math.min(pdf.numPages,TIMETABLE_PAGES);n++){
      const page=await pdf.getPage(n),view=page.getViewport({scale:1}),{items}=await page.getTextContent(),words=[];
      for(const item of items){const text=item.str||'';if(!text.trim())continue;const [a,b,,,x,y]=pdfjs.Util.transform(view.transform,item.transform),h=Math.hypot(item.transform[2],item.transform[3]);if(Math.abs(b)>Math.abs(a))continue;for(const m of text.matchAll(/\S+/g))words.push({text:m[0],x0:x+item.width*m.index/text.length,x1:x+item.width*(m.index+m[0].length)/text.length,y,h});}
      page.cleanup();let shown=null;
      pages.push({title:words.slice(0,40).map(w=>w.text).join(' '),words:words.length,picture:()=>(shown?pictureOf(shown):''),read:async(known,step=onProgress)=>{
        const {gray,scale}=await render(await pdf.getPage(n));shown=gray;if(words.length<12){const found=await timetableFromImage(gray,known,step);if(found)shown=found.flat;return found;}
        // Il testo c'è già: le righe disegnate dicono le caselle, le parole ci finiscono dentro.
        const grid=image.findGrid(gray,{share:0.93}),big=words.map(w=>({text:w.text,x0:w.x0*scale,x1:w.x1*scale,y:w.y*scale,h:w.h*scale})),drawn=grid&&sheet.lessonsFromCells(sheet.fillCells(grid.cells,big),known),bare=sheet.lessonsFromWords(words,known);
        if(drawn&&drawn.items.length>=Math.max(1,(bare?.items.length||0)*0.6))return drawn;
        const lines=[];for(const w of [...words].sort((a,b)=>a.y-b.y||a.x0-b.x0)){const last=lines.at(-1);if(last&&Math.abs(last.y-w.y)<w.h*0.5)last.text+=' '+w.text;else lines.push({y:w.y,text:w.text});}
        return bare||sheet.lessonsFromText(lines.map(l=>l.text).join('\n'),known);}});
    }
    // Le pagine senza un orario (copertina, note) non si propongono, se ce ne sono altre.
    const good=pages.filter(p=>p.words>=12);return {pages:good.length?good:pages.slice(0,MAX_PAGES),close:()=>loading.destroy()};
  }catch(error){await loading.destroy();throw error;}
}
