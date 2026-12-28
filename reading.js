'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const papers = $$('#list li');
const normal = (value) => value.toLowerCase().replace(/[\s.、–—-]/g,'');
let tag = '', ascending = false;
for (const entry of papers) {
  entry.search = normal([entry.textContent,entry.dataset.tags,entry.dataset.extra].join(' '));
}
function filter() {
  const terms = $('#query').value.trim().split(/\s+/).map(normal);
  let count=0;
  for (const entry of papers) {
    entry.hidden = (tag && !entry.dataset.tags.split(' ').includes(tag)) || !terms.every(q=>entry.search.includes(q));
    if (!entry.hidden) count++;
  }
  $('#amount').textContent = count+' 篇';
  $('#empty').hidden = count>0;
}
$('#query').oninput=filter;
for (const button of $$('.filters button')) button.onclick=()=>{
  tag=button.dataset.tag;
  for(const b of $$('.filters button')) b.setAttribute('aria-pressed',b===button);
  filter();
};
$('#clear').onclick=()=>{ $('#query').value=''; $('.filters button').click(); };
$('#order').onclick=()=>{
  ascending=!ascending;
  $('#order').classList.toggle('up',ascending);
  $('#order').setAttribute('aria-label',ascending?'按年份降序排列':'按年份升序排列');
  $('#list').replaceChildren(...(ascending?[...papers].reverse():papers));
};

// 标题链接始终指向双栏 PDF。本机直接打开目录时，沿用系统的 PDF 阅读器。
const links = new Map($$('.paper').map(a=>[a.getAttribute('href').slice(0,-4),a]));
const scrollBox=$('#scroll'), sheets=$('#sheets'), num=$('#num'), statusBox=$('#status');
const originalTitle=document.title;
let book=null, catalogueY=0;
if (location.protocol!=='file:') {
  history.scrollRestoration='manual';
  for (const [id,link] of links) link.onclick=(e)=>{
    if(e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    catalogueY=window.scrollY;
    history.pushState({fromList:true},'', '#'+id);
    route();
  };
  $('#back').onclick=e=>{
    e.preventDefault();
    if(history.state?.fromList) history.back();
    else {history.replaceState(null,'',location.pathname+location.search); route();}
  };
  window.addEventListener('popstate',route);
  route();
}
function route(){
  const link=links.get(location.hash.slice(1));
  if(book) {
    book.watcher?.disconnect();
    book.job?.destroy();
    book=null;
  }
  sheets.replaceChildren();
  $('#catalogue').hidden=!!link;
  $('#reading').hidden=!link;
  if (!link) {
    document.title=originalTitle;
    window.scrollTo(0,catalogueY);
    return;
  }
  const current={link,mode:'both',zoom:1,page:1,n:parseInt(link.querySelector('.end').textContent)};
  book=current;
  const title=link.querySelector('.title').textContent;
  $('h2').textContent=title;
  $('h2').title=title;
  document.title=title+' · FEL 论文选读';
  $('#pdf').href=link.href;
  statusBox.hidden=false;
  statusBox.textContent='正在打开 PDF…';
  scrollBox.scrollTop=0;
  scrollBox.scrollLeft=0;
  controls();
  openFile(current);
}
function fallback(node){
  const direct=document.createElement('a');
  direct.href=book.link.href;
  direct.textContent='直接打开双栏 PDF';
  node.replaceChildren('当前页面未能载入，',direct);
  node.hidden=false;
}
async function openFile(current){
  try {
    const pdf = await import('./pdf.min.js');
    if (current!==book) return;
    pdf.GlobalWorkerOptions.workerSrc='./pdf.worker.min.js';
    current.job=pdf.getDocument({url:current.link.href,isEvalSupported:false});
    current.job.onProgress=({loaded,total})=>{
      if(current===book && total) statusBox.textContent='正在打开 PDF · '+Math.min(100,Math.floor(loaded/total*100))+'%';
    };
    const doc=await current.job.promise;
    const first=await doc.getPage(1);
    if (current!==book) return;
    const {width,height}=first.getViewport({scale:1});
    Object.assign(current,{doc,n:doc.numPages,ratio:width/height});
    for(let i=1;i<=current.n;i++){
      const sheet=document.createElement('div');
      sheet.className='sheet';
      sheet.dataset.page=i;
      sheet.setAttribute('aria-label','第 '+i+' 页');
      sheets.append(sheet);
    }
    statusBox.hidden=true;
    layout(0);
  } catch(error) {
    if(book===current) fallback(statusBox);
  }
}
function controls() {
  num.value=book.page;
  $('#total').textContent='/ '+book.n;
  $('#prev').disabled=book.page<=1;
  $('#next').disabled=book.page>=book.n;
  $('#fit').textContent=Math.round(book.zoom*100)+'%';
  $('#smaller').disabled=book.zoom<=.75;
  $('#bigger').disabled=book.zoom>=3;
  for (const b of $$('.modes button')) b.setAttribute('aria-pressed',b.dataset.mode===book.mode);
}
// 每次切换栏位时保留同一页的阅读位置。只绘制屏幕附近的 PDF 页。
function offset(){
  if (!book?.step) return 0;
  return Math.max(0,(scrollBox.scrollTop-sheets.firstElementChild.offsetTop)/book.step);
}
function layout(at){
  const current=book;
  controls();
  if (!current.doc) return;
  current.watcher?.disconnect();
  const full=current.mode==='both';
  const width=scrollBox.clientWidth;
  const base=Math.min(width-(width<780?10:36),full?1480:830);
  sheets.style.width=Math.floor(base*current.zoom)+'px';
  const blocks=Array.from(sheets.children);
  for (const sheet of blocks){
    sheet.task?.cancel();
    sheet.replaceChildren();
    sheet.style.aspectRatio=String(current.ratio*(full?1:.5));
  }
  current.step=blocks[0].getBoundingClientRect().height+parseFloat(getComputedStyle(sheets).rowGap);
  scrollBox.scrollTop=at?blocks[0].offsetTop+at*current.step:0;
  scrollBox.scrollLeft=(scrollBox.scrollWidth-scrollBox.clientWidth)/2;
  const observer=new IntersectionObserver(entries=>{
    if(book!==current || current.watcher!==observer) return;
    for (const {target,isIntersecting} of entries){
      if(isIntersecting) draw(target,current,observer);
      else if(target.hasChildNodes()){
        target.task?.cancel();
        target.replaceChildren();
      }
    }
  },{root:scrollBox,rootMargin:'420px 0px'});
  current.watcher=observer;
  for (const sheet of blocks) observer.observe(sheet);
}
async function draw(sheet,current,observer){
  const canvas=document.createElement('canvas');
  sheet.replaceChildren(canvas);
  try{
    const page=await current.doc.getPage(+sheet.dataset.page);
    if(current!==book || observer!==current.watcher || !canvas.isConnected) return;
    const raw=page.getViewport({scale:1});
    const full=current.mode==='both';
    const width=sheet.clientWidth*(full?1:2);
    const scale=Math.min(3600,width*Math.min(3,Math.max(1.7,devicePixelRatio)))/raw.width;
    const viewport=page.getViewport({scale});
    canvas.width=Math.ceil(viewport.width*(full?1:.5));
    canvas.height=Math.ceil(viewport.height);
    const shift=current.mode==='notes'?-viewport.width/2:0;
    sheet.task=page.render({canvas,viewport,transform:[1,0,0,1,shift,0]});
    await sheet.task.promise;
    page.cleanup();
  } catch (error) {
    if(current===book && canvas.isConnected) fallback(sheet);
  }
}
function jump(to){
  if(!book?.doc) return;
  const page=Math.max(1,Math.min(book.n,to||book.page));
  scrollBox.scrollTop=(page-1)*book.step;
  book.page=page;
  controls();
}
$('#prev').onclick=()=>jump(book.page-1);
$('#next').onclick=()=>jump(book.page+1);
num.onfocus=()=>num.select();
num.onchange=()=>jump(parseInt(num.value,10));
num.onkeydown=e=>{if(e.key==='Enter') num.blur()};
scrollBox.onscroll=()=>{
  if(!book?.step) return;
  const page=Math.min(book.n,Math.floor(offset()+Math.min(.48,scrollBox.clientHeight*.35/book.step))+1);
  if (page!==book.page) {book.page=page;controls();}
};
for(const button of $$('.modes button')) button.onclick=()=>{
  if(button.dataset.mode===book.mode) return;
  const at=offset();
  book.mode=button.dataset.mode;
  book.zoom=1;
  layout(at);
};
function zoom(value){
  const at=offset();
  book.zoom=value;
  layout(at);
}
$('#smaller').onclick=()=>zoom(book.zoom-.25);
$('#bigger').onclick=()=>zoom(book.zoom+.25);
$('#fit').onclick=()=>zoom(1);
let resized;
window.addEventListener('resize',()=>{
  clearTimeout(resized);
  resized=setTimeout(()=>{if(book?.doc) layout(offset())},160);
});
document.addEventListener('keydown',e=>{
  if(!book || e.target===num) return;
  if(e.key==='Escape') $('#back').click();
  if(e.key==='ArrowRight') jump(book.page+1);
  if(e.key==='ArrowLeft') jump(book.page-1);
});

