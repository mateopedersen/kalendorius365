// The greeting is drawn directly from the editable fields on this page.
const palettes = [
  ['#24503c', '#558366', '#d79533', '#faf6ea'],
  ['#194756', '#477783', '#be5738', '#f4f8f8'],
  ['#722f44', '#946175', '#bd7741', '#ffF8f5'],
  ['#3d531e', '#718f54', '#92648e', '#faf8ed'],
  ['#345347', '#699480', '#bf6755', '#f5faef'],
  ['#205845', '#478662', '#c75e69', '#fff8f2'],
  ['#1b5137', '#498547', '#daa229', '#fbfaed'],
  ['#25483c', '#607e4a', '#db7720', '#fff8e6'],
  ['#47432a', '#9a733d', '#a23944', '#fff7e4'],
  ['#354464', '#607a92', '#c24c52', '#f9f7ef'],
  ['#713423', '#88572c', '#d68d28', '#fff6e7'],
  ['#443350', '#736889', '#b47242', '#faf6f8'],
  ['#194239', '#387057', '#b33532', '#fbf7ed'],
];

function bough(ctx, colors, rotate) {
  ctx.save();
  if (rotate) { ctx.translate(1200,840); ctx.rotate(Math.PI); }
  ctx.translate(33,31);
  ctx.lineWidth=3;
  ctx.strokeStyle=colors[0];
  ctx.beginPath();
  ctx.moveTo(34,246); ctx.bezierCurveTo(14,104,101,15,330,56); ctx.stroke();
  const leaf=(x,y,a,n,fill)=>{
    ctx.save(); ctx.translate(x,y); ctx.rotate(a); ctx.scale(n,n);
    ctx.fillStyle=fill; ctx.beginPath();
    ctx.moveTo(0,0); ctx.bezierCurveTo(14,-17,40,-15,60,0);
    ctx.bezierCurveTo(40,13,16,14,0,0); ctx.fill();
    ctx.lineWidth=1.5; ctx.strokeStyle=colors[3];
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(42,0); ctx.stroke(); ctx.restore();
  };
  for (const [x,y,a,n,i] of [
    [32,220,-1.99,.89,1],[34,194,-.69,1.06,0],[43,155,-1.81,1.13,1],
    [57,123,-.10,.87,1],[79,99,-1.39,1.17,0],[101,82,-.94,.94,1],
    [123,71,.38,1.15,0],[160,59,-.71,1.29,1],[200,50,.47,.91,1],
    [237,47,-.4,1,0],[266,50,.49,.85,1],[305,53,-.22,1.06,1]
  ]) leaf(x,y,a,n,colors[i]);
  for (const [x,y,r] of [[53,206,8],[71,191,6],[72,211,6],[106,134,8],[194,89,6],[215,102,9],[221,82,6],[313,78,5]]) {
    ctx.fillStyle=colors[2]; ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#fff9'; ctx.beginPath(); ctx.arc(x-2,y-2,r*.3,0,Math.PI*2); ctx.fill();
  }
  ctx.restore();
}

export function wrapMessage(text, width, measure) {
  const paragraphs=text.trim().split(/\r\n?|\n/u);
  if (paragraphs.length>1) {
    return paragraphs.flatMap(p=>p.trim() ? wrapMessage(p,width,measure) : ['']);
  }
  const lines=[];
  let line='';
  for (const word of text.trim().split(/\s+/u)) {
    const next=line ? line+' '+word : word;
    if (measure(next)<=width) { line=next; continue; }
    if (line) lines.push(line);
    line='';
    const chars=typeof Intl.Segmenter==='function'
      ? [...new Intl.Segmenter('lt',{granularity:'grapheme'}).segment(word)].map(p=>p.segment)
      : Array.from(word);
    for (const char of chars) {
      if (line && measure(line+char)>width) { lines.push(line); line=''; }
      line+=char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCard(ctx, color, words) {
  ctx.fillStyle=color[3]; ctx.fillRect(0,0,1200,840);
  ctx.strokeStyle='#bd9959'; ctx.lineWidth=2; ctx.strokeRect(26,26,1148,788);
  ctx.lineWidth=1; ctx.strokeRect(33,33,1134,774);
  bough(ctx,color,false); bough(ctx,color,true);
  ctx.save();
  ctx.translate(600,132);
  for(let i=0;i<8;i++){
    ctx.rotate(Math.PI/4);ctx.fillStyle=color[2];
    ctx.beginPath();ctx.ellipse(0,18,4,11,0,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle=color[0]; ctx.textAlign='center';ctx.textBaseline='middle';
  function setLines(text,font,max,size,y,height) {
    let lines;
    do {
      ctx.font=font.replace('SIZE',size+'px');
      lines=wrapMessage(text,max,w=>ctx.measureText(w).width);
      if (lines.length*size*1.28<=height) break;
      size-=1;
    } while (size>=16);
    if(size<16) return false;
    lines.forEach((line,i)=>ctx.fillText(line,600,y+(i-(lines.length-1)/2)*size*1.28,max));
    return true;
  }
  const [title,body,signed]=words;
  if (title && !setLines(title,'bold SIZE Georgia,serif',884,76,256,169)) return false;
  if (body && !setLines(body,'SIZE Georgia,serif',868,51,title ? (signed ? 478 : 513) : 401,title ? (signed ? 254 : 322) : 372)) return false;
  if (signed && !setLines(signed,'italic SIZE Georgia,serif',755,46,662,99)) return false;
  return Boolean(title || body);
}

export function setupPostcard(root) {
  const section=root.querySelector('#sveikinimas');
  if(!section) return;
  const part=selector=>section.querySelector(selector);
  const canvas=part('canvas');
  let ctx;
  try { ctx=canvas?.getContext?.('2d'); } catch { return; }
  const sample=part('#nd-examples');
  if (!ctx || !sample) return;
  const drafts=[...sample.querySelectorAll('li')].map(item=>({
    title:item.querySelector('strong').textContent, text:item.querySelector('p').textContent,
  }));
  if(!drafts.length) return;
  const title=part('#nd-card-hello'), body=part('#nd-card-text'), signature=part('#nd-card-sign');
  const style=part('#nd-card-style'), status=part('#nd-card-status'), save=part('#nd-card-save');
  const plain=part('#nd-card-plain'), copy=part('#nd-card-copy');
  const colors=palettes[Number(root.dataset.namedaysMonth)] || palettes[0];
  for(const [i,draft] of drafts.entries()) style.add(new Option(draft.title,String(i)));
  style.add(new Option('Rašyti savo tekstą',String(drafts.length)));
  drafts.push({text:''});
  let current=0;
  style.value='0';
  body.value=drafts[0].text;
  const words=()=>[title.value.trim(),body.value.trim(),signature.value.trim()];
  const update=()=>{
    plain.hidden=true; plain.value='';
    const valid=drawCard(ctx,colors,words());
    copy.disabled=save.disabled=!valid;
    status.textContent=valid ? '' : (title.value.trim() || body.value.trim()) ? 'Sutrumpinkite tekstą, kad jis tilptų atviruke.' : 'Įrašykite antraštę arba linkėjimą.';
  };
  style.addEventListener('change',()=>{
    drafts[current].text=body.value;
    current=Number(style.value);
    body.value=drafts[current].text;
    update();
  });
  for (const field of [title,body,signature]) field.addEventListener('input',update);
  copy.addEventListener('click',async()=>{
    const text=words().filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      status.textContent='Sveikinimas nukopijuotas.';
    } catch {
      plain.hidden=false; plain.value=text; plain.focus(); plain.select();
      status.textContent='Pažymėtą tekstą galite nukopijuoti patys.';
    }
  });
  save.addEventListener('click',()=>{
    canvas.toBlob(blob=>{
      if(!blob){ status.textContent='Paveikslėlio sukurti nepavyko. Galite nukopijuoti tekstą.'; return; }
      globalThis.Calendar365Downloads.save(blob,'su-vardadieniu.png','image/png');
      status.textContent='Atvirukas paruoštas. Dydis 1200 × 840 taškų.';
    },'image/png');
  });
  update();
  sample.hidden=true;
  part('.nd-card-editor').hidden=false;
}
