/* BlotFigure-style, non-modal marker reference and contextual band/label controls.
 * A reference is schematic; calibration positions always come from the original-image canvas. */
(function(G){
  'use strict';
  const App=G.App,UI=G.UI,L=G.L,E=G.Engine,$=id=>document.getElementById(id),esc=UI.esc,S=()=>App.S;
  const card=document.createElement('aside');card.id='markerReference';card.className='marker-reference-card hidden';$('editorBox').appendChild(card);
  const picker=document.createElement('div');picker.id='markerBandPop';picker.className='marker-small-pop hidden';document.body.appendChild(picker);
  const labels=document.createElement('div');labels.id='markerLabelPop';labels.className='marker-small-pop hidden';document.body.appendChild(labels);
  [picker,labels].forEach(p=>{p.setAttribute('role','dialog');p.setAttribute('aria-modal','false');});
  let active=null,moving=null,candidate='',applied='',selected=null,twoStep=0,twoStepFresh=false,bandTarget=null,labelTarget=null;
  // Floating-panel positions belong to this editing session, never to figure state or undo.
  const popPositions=new Map();let popDrag=null;
  const current=()=>S()&&S().markers.includes(active)?active:null;
  const index=m=>S().markers.indexOf(m);
  const size=(bp,m)=>{
    const u=m?.unit||(App.gelKind()==='protein'?'kDa':'bp');
    if(G.Ladders.isInlineUnit(u)||u==='auto'||u==='none')return G.Ladders.fmt(bp,u);
    const k=u==='kDa'?'kDa':u==='kb'?'kb':'bp';
    return G.Ladders.fmt(bp,u)+' '+k;
  };
  function closePicker(){endPopDrag(picker);picker.classList.add('hidden');bandTarget=null;}
  function closeLabels(){endPopDrag(labels);labels.classList.add('hidden');labelTarget=null;}
  function close(){active=null;selected=null;twoStep=0;twoStepFresh=false;card.classList.add('hidden');closePicker();if(App.mode==='marker-band')G.FigEdit.setMode(null);}
  // The phone instruction banner changes height with language/selected band. Measure it rather
  // than hiding the card's close button or the top of the real lane behind a fixed offset.
  function layout(){
    const box=$('editorBox').getBoundingClientRect(),banner=$('modeBanner'),bar=$('selBar');
    const br=banner.getBoundingClientRect(),sr=bar.getBoundingClientRect();
    const top=(UI.isPhone()||banner.parentNode===$('editorBox'))&&!banner.classList.contains('hidden')?Math.max(0,br.bottom-box.top+8):0;
    const bottom=!bar.classList.contains('hidden')?Math.max(0,box.bottom-sr.top+8):0;
    card.style.top=Math.max(UI.isPhone()?8:10,top)+'px';
    card.style.maxHeight=Math.max(40,box.height-Math.max(10,top)-bottom-10)+'px';
    return {top,bottom};
  }
  // Safari reports "ResizeObserver loop completed with undelivered notifications" when a callback writes
  // the very box being observed. Coalescing to the next frame settles in one pass instead of looping.
  let layoutFrame=0;
  const layoutObserver=new ResizeObserver(()=>{
    if(layoutFrame)return;
    layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;if(current())layout();});
  });
  [$('editorBox'),$('modeBanner'),$('selBar')].forEach(el=>layoutObserver.observe(el));
  function movePop(pop,x,y,remember=false){
    const v=window.visualViewport;
    const vLeft=v?.offsetLeft||0, vTop=v?.offsetTop||0, width=v?.width||innerWidth, height=v?.height||innerHeight;
    let left=vLeft+8, top=vTop+8, right=vLeft+width-8, bottom=vTop+height-8;
    // Keep floating panels clear of the phone bottom navigation and the on-screen keyboard.
    const nav=$('mNav');
    if(nav&&nav.getClientRects().length){
      const nr=nav.getBoundingClientRect();
      if(nr.height>0&&nr.top<bottom&&nr.top>top)bottom=Math.min(bottom,nr.top-6);
    }
    if(bottom-top<80)bottom=top+80;
    const maxW=Math.max(1,right-left)+'px',maxH=Math.max(1,bottom-top)+'px';
    if(pop.style.maxWidth!==maxW)pop.style.maxWidth=maxW;
    if(pop.style.maxHeight!==maxH)pop.style.maxHeight=maxH;
    const r=pop.getBoundingClientRect();
    const pos={x:E.clamp(x,left,Math.max(left,right-r.width)),y:E.clamp(y,top,Math.max(top,bottom-r.height))};
    // assigning an unchanged value still marks the box dirty and re-fires the observer
    if(pop.style.left!==pos.x+'px')pop.style.left=pos.x+'px';
    if(pop.style.top!==pos.y+'px')pop.style.top=pos.y+'px';
    if(remember)popPositions.set(pop,pos);
  }
  function place(pop,rect){
    pop.classList.remove('hidden');const pos=popPositions.get(pop);
    movePop(pop,pos?pos.x:rect.right+8,pos?pos.y:Math.max(54,rect.top),!!pos);
  }
  function popTitle(title){return `<button type="button" class="marker-pop-grip" title="${L('拖动移动；方向键微调','Drag to move; arrow keys nudge')}" aria-label="${esc(title)} · ${L('移动面板','Move panel')}">${esc(title)}</button>`;}
  function endPopDrag(pop){
    if(!popDrag||(pop&&popDrag.pop!==pop))return;const d=popDrag;popDrag=null;
    d.pop.classList.remove('is-dragging');if(d.pop.hasPointerCapture(d.id))d.pop.releasePointerCapture(d.id);
  }
  [picker,labels].forEach(pop=>{
    pop.addEventListener('pointerdown',e=>{
      const handle=e.target.closest('.marker-pop-grip');if(!handle||e.button!==0||popDrag)return;
      e.preventDefault();e.stopPropagation();handle.focus({preventScroll:true});
      const r=pop.getBoundingClientRect();popDrag={pop,id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top};
      pop.classList.add('is-dragging');try{pop.setPointerCapture(e.pointerId);}catch(_){} // synthetic/ended pointers have no capture
    });
    pop.addEventListener('lostpointercapture',()=>endPopDrag(pop));
    pop.addEventListener('keydown',e=>{
      if(e.isComposing||!e.target.closest('.marker-pop-grip'))return;
      const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;
      e.preventDefault();const r=pop.getBoundingClientRect(),step=e.shiftKey?20:5;movePop(pop,r.left+d[0]*step,r.top+d[1]*step,true);
    });
  });
  window.addEventListener('pointermove',e=>{
    const d=popDrag;if(!d||d.id!==e.pointerId)return;if(e.cancelable)e.preventDefault();
    movePop(d.pop,d.left+e.clientX-d.x,d.top+e.clientY-d.y,true);
  },{passive:false});
  ['pointerup','pointercancel'].forEach(type=>window.addEventListener(type,e=>{if(popDrag?.id===e.pointerId)endPopDrag();}));
  window.addEventListener('blur',()=>endPopDrag());
  function keepPopsVisible(){[picker,labels].forEach(pop=>{if(!pop.classList.contains('hidden')){const r=pop.getBoundingClientRect();movePop(pop,r.left,r.top,popPositions.has(pop));}});}
  window.addEventListener('resize',()=>{endPopDrag();keepPopsVisible();});
  window.visualViewport?.addEventListener('resize',keepPopsVisible);
  window.visualViewport?.addEventListener('scroll',keepPopsVisible);
  let popFrame=0;
  const popObserver=new ResizeObserver(()=>{
    if(popFrame)return;
    popFrame=requestAnimationFrame(()=>{popFrame=0;keepPopsVisible();});
  });[picker,labels].forEach(pop=>popObserver.observe(pop));
  // A single, explicit model-selection flow is shared by the sidebar and calibration reference.
  const modelDlg=document.createElement('div');modelDlg.id='markerModelDlg';modelDlg.className='dlg hidden';
  modelDlg.innerHTML=`<div class="dlg-body marker-model-body" role="dialog" aria-modal="true" aria-labelledby="markerModelTitle"><button class="dlg-x" id="markerModelClose" aria-label="${L('关闭','Close')}">×</button><h3 id="markerModelTitle">${L('选择 Marker 型号','Choose a Marker ladder')}</h3><p class="marker-model-target" id="markerModelTarget"></p><label class="field"><span id="markerModelSearchLabel">${L('搜索品牌、型号、货号或条带大小','Search brand, model, catalogue number or band size')}</span><input type="search" id="markerModelSearch" autocomplete="off" aria-labelledby="markerModelSearchLabel"></label><div class="marker-model-columns"><div id="markerModelResults" class="marker-model-results" aria-label="${L('型号列表','Ladder models')}"></div><div id="markerModelPreview" class="marker-model-preview" aria-live="polite"></div></div><p class="hint" id="markerModelHint"></p><div class="marker-model-footer"><button class="btn" id="markerModelCustom">${L('没有我的型号？自定义…','Missing your ladder? Add one…')}</button><button class="btn" id="markerModelCancel">${L('取消','Cancel')}</button><button class="btn primary" id="markerModelApply">${L('应用并识别','Apply and detect')}</button></div></div>`;
  document.body.appendChild(modelDlg);
  let modelTarget=null,modelCandidate='',modelReturn=null;
  const validModelTarget=()=>modelTarget&&S()===modelTarget.state&&S().markers.includes(modelTarget.marker)&&App.gelKind()===modelTarget.kind;
  function closeModel(restore=true){
    const target=modelTarget;modelDlg.classList.add('hidden');modelTarget=null;
    if(restore){const fallback=target&&S()===target.state?document.querySelector(`.mk-card[data-mi="${index(target.marker)}"] [data-f="ladder"]`):null;(modelReturn?.isConnected?modelReturn:fallback)?.focus({preventScroll:true});}
    modelReturn=null;
  }
  function applyModel(marker,id){
    const mi=S()?.markers.indexOf(marker),lad=G.Ladders.get(id);
    if(mi==null||mi<0||!lad||G.Ladders.kindOf(lad)!==App.gelKind())return false;
    if(active===marker){selected=null;twoStep=0;twoStepFresh=false;closePicker();}
    marker.ladderId=id;marker.bands=[];marker.ladderLocked=true;marker.userAssigned=true;App.prefLadder=id;
    App.alignMarker(mi);App.commit();return true;
  }
  function modelMatches(lad,query){
    const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean),hay=(lad.name+' '+lad.id+' '+lad.sizes.join(' ')).toLowerCase();
    return words.every(w=>hay.includes(w));
  }
  function renderModels(keepScroll=false){
    if(!validModelTarget()){closeModel(false);return;}
    const m=modelTarget.marker,kind=modelTarget.kind,query=$('markerModelSearch').value,scroll=keepScroll===true?$('markerModelResults').scrollTop:0;
    const all=G.Ladders.ordered(kind).filter(l=>modelMatches(l,query));
    if(!all.some(l=>l.id===modelCandidate))modelCandidate=all.some(l=>l.id===m.ladderId)?m.ladderId:(all[0]?.id||'');
    $('markerModelTarget').textContent=L(`修改泳道 ${m.lane+1} 的 Marker；其他泳道不变`,`Editing the Marker in lane ${m.lane+1}; other lanes stay unchanged`);
    $('markerModelHint').textContent=tapMode()
      ?L('选择仅预览；点按“应用并识别”后才更新当前泳道。点按右侧 ☆ 可星标为常用，以后优先用它识别 Marker 泳道。','Selecting previews only. Apply and detect updates this lane. Tap ☆ to star common ladders for automatic lane priority.')
      :L('选择仅预览；点“应用并识别”后才更新当前泳道。点右侧 ☆ 可星标为常用，以后优先用它识别 Marker 泳道。','Selecting previews only. Apply and detect updates this lane. Click ☆ to star common ladders for automatic lane priority.');
    const handleDeleteCustomModel=id=>{
      const target=G.Ladders.get(id);
      if(!target||!target.custom)return;
      UI.deleteCustomLadder(id);
      if(!validModelTarget())return;
      if(modelCandidate===id)modelCandidate=modelTarget.marker.ladderId||'';
      renderModels(true);
      ($('markerModelResults').querySelector(`[data-model-id="${modelCandidate}"]`)||$('markerModelSearch'))?.focus({preventScroll:true});
    };
    $('markerModelResults').innerHTML=all.length?all.map(l=>{
      const fav=G.Ladders.isFavorite(l.id);
      const delBtn=l.custom?`<button type="button" class="marker-del-btn" data-del-custom="${esc(l.id)}" aria-label="${esc(L('删除自定义型号','Delete custom ladder'))}" title="${esc(L('删除此自定义 Marker','Delete this custom Marker'))}">×</button>`:'';
      return `<div class="marker-model-row"><button type="button" data-model-id="${esc(l.id)}" aria-pressed="${l.id===modelCandidate}" class="marker-model-result${l.id===modelCandidate?' selected':''}"><span>${esc(l.name)}</span><small>${fav?'★ ':''}${l.custom?L('自定义 · ','Custom · '):''}${L(`${l.sizes.length} 条带`,`${l.sizes.length} bands`)} · ${kind==='protein'?'kDa':'bp'}${l.id===m.ladderId?' · '+L('当前','Current'):''}</small></button><button type="button" class="marker-star-btn" data-star-id="${esc(l.id)}" aria-pressed="${fav}" aria-label="${fav?L('取消星标常用','Remove from starred'):L('星标为常用','Star as common')}" title="${fav?L('取消星标常用','Remove from starred'):L('星标为常用（自动识别优先使用）','Star as common (prioritised in detection)')}">${fav?'★':'☆'}</button>${delBtn}</div>`;
    }).join(''):`<p class="marker-model-empty">${L('没有找到型号。试试品牌或货号，也可添加自定义型号。','No matching ladder. Try a brand or catalogue number, or add a custom ladder.')}</p>`;
    $('markerModelResults').querySelectorAll('[data-model-id]').forEach(btn=>btn.onclick=()=>{modelCandidate=btn.dataset.modelId;renderModels(true);$('markerModelResults').querySelector(`[data-model-id="${modelCandidate}"]`)?.focus({preventScroll:true});});
    $('markerModelResults').querySelectorAll('[data-star-id]').forEach(btn=>btn.onclick=()=>{G.Ladders.toggleFavorite(btn.dataset.starId);renderModels(true);$('markerModelResults').querySelector(`[data-star-id="${btn.dataset.starId}"]`)?.focus({preventScroll:true});});
    $('markerModelResults').querySelectorAll('[data-del-custom]').forEach(btn=>btn.onclick=e=>{e.stopPropagation();handleDeleteCustomModel(btn.dataset.delCustom);});
    $('markerModelResults').scrollTop=scroll;
    const lad=G.Ladders.get(modelCandidate);
    $('markerModelApply').disabled=!lad;
    $('markerModelPreview').innerHTML=lad?`<h4>${esc(lad.name)}</h4><p class="hint">${L('从大到小','Largest to smallest')} · ${kind==='protein'?'kDa':'bp'}${lad.custom?' · '+L('自定义型号','Custom ladder'):''}</p><div class="model-size-chips">${lad.sizes.map(bp=>`<span class="${(lad.ref||[]).includes(bp)?'reference':''}">${bp}${(lad.ref||[]).includes(bp)?' ★':''}</span>`).join('')}</div>${(lad.ref||[]).length?`<p class="hint">${L('★ 为厂家标明的参考带；实际位置需对照原图。','★ marks manufacturer reference bands; check actual positions on your gel.')}</p>`:''}<div class="marker-preview-actions"><button type="button" class="btn sm" id="markerModelFavorite">${G.Ladders.isFavorite(lad.id)?L('★ 已星标为常用','★ Starred as common'):L('☆ 星标为常用','☆ Star as common')}</button>${lad.custom?`<button type="button" class="btn sm danger" id="markerModelDeleteCustom">${L('删除此型号','Delete ladder')}</button>`:''}</div><p class="hint">${L('星标后，导入或重新识别时将优先用它查找 Marker 泳道。','Starred ladders are checked first to identify marker lanes.')}</p>`:`<p class="hint">${L('可在库管理中添加自定义条带大小。','Custom band sizes can be added in the marker library.')}</p>`;
    if($('markerModelFavorite'))$('markerModelFavorite').onclick=()=>{G.Ladders.toggleFavorite(lad.id);renderModels(true);$('markerModelFavorite')?.focus();};
    if($('markerModelDeleteCustom'))$('markerModelDeleteCustom').onclick=()=>handleDeleteCustomModel(lad.id);
  }
  function chooseModel(mi,anchor){
    const marker=S()?.markers[mi];if(!marker)return;
    UI.flushPending();closePicker();closeLabels();modelTarget={marker,state:S(),kind:App.gelKind()};modelCandidate=marker.ladderId;modelReturn=anchor||document.activeElement;
    $('markerModelClose').setAttribute('aria-label',L('关闭','Close'));$('markerModelResults').setAttribute('aria-label',L('型号列表','Ladder models'));
    $('markerModelTitle').textContent=L('选择 Marker 型号','Choose a Marker ladder');$('markerModelSearchLabel').textContent=L('搜索品牌、型号、货号或条带大小','Search brand, model, catalogue number or band size');
    $('markerModelApply').textContent=L('应用并识别','Apply and detect');$('markerModelCancel').textContent=L('取消','Cancel');$('markerModelCustom').textContent=L('没有我的型号？自定义…','Missing your ladder? Add one…');
    $('markerModelSearch').value='';modelDlg.classList.remove('hidden');renderModels();$('markerModelResults').querySelector('.selected')?.scrollIntoView({block:'nearest'});$('markerModelSearch').focus();
  }
  $('markerModelSearch').oninput=renderModels;
  $('markerModelClose').onclick=()=>closeModel();$('markerModelCancel').onclick=()=>closeModel();
  $('markerModelApply').onclick=()=>{
    if(!validModelTarget())return closeModel(false);const m=modelTarget.marker,id=modelCandidate;
    if(id!==m.ladderId)applyModel(m,id);else{App.alignMarker(index(m));App.commit();}closeModel();UI.toast(L('型号已应用，请核对实际条带','Ladder applied; review the actual bands'));
  };
  $('markerModelCustom').onclick=()=>{if(!validModelTarget())return;const mi=index(modelTarget.marker),trigger=modelReturn;closeModel(false);UI.openMarkerLibrary(mi,trigger);};
  UI.bindMarkerDialog(modelDlg,closeModel);
  const tapMode=()=>!!(G.Mobile?.isPhone?.()||UI.isPhone()||window.matchMedia?.('(pointer: coarse)')?.matches);
  function guideBannerText(m) {
    const t = tapMode();
    if (!m || selected == null) return t
      ? L('点按黄色泳道条带选大小，或点按“首尾两点快速对齐”只需标 2 个端点即可自动对齐全部；拖黄线微调', 'Tap a band on the yellow lane, or use 2-point quick align to auto-align from top & bottom bands')
      : L('点黄色泳道条带选大小，或点“首尾两点快速对齐”只需标 2 个端点即可自动对齐全部；拖黄线微调', 'Click a band on the yellow lane, or use 2-point quick align to auto-align from top & bottom bands');
    if (twoStep === 1) return t
      ? L(`第 1/2 步：在黄色 Marker 泳道上点按「${size(selected, m)}」的实际条带`, `Step 1/2: tap the real ${size(selected, m)} band on the yellow marker lane`)
      : L(`第 1/2 步：在黄色 Marker 泳道上点「${size(selected, m)}」的实际条带`, `Step 1/2: click the real ${size(selected, m)} band on the yellow marker lane`);
    if (twoStep === 2) return t
      ? L(`第 2/2 步：在黄色 Marker 泳道上点按「${size(selected, m)}」的实际条带（标完自动对齐其余条带）`, `Step 2/2: tap the real ${size(selected, m)} band on the yellow lane — remaining bands auto-align`)
      : L(`第 2/2 步：在黄色 Marker 泳道上点「${size(selected, m)}」的实际条带（标完自动对齐其余条带）`, `Step 2/2: click the real ${size(selected, m)} band on the yellow lane — remaining bands auto-align`);
    return t
      ? L(`已选 ${size(selected, m)}，点按黄色 Marker 泳道上的实际条带`, `${size(selected, m)} selected: tap its real band on the yellow marker lane`)
      : L(`已选 ${size(selected, m)}，点黄色 Marker 泳道上的实际条带`, `${size(selected, m)} selected: click its real band on the yellow marker lane`);
  }
  function refreshBanner(){
    const m=current();
    if(!m||App.mode!=='marker-band')return false;
    $('modeText').textContent=guideBannerText(m);
    return true;
  }
  function diagram(lad,m){
    const ks=lad.sizes,H=Math.max(200,ks.length*18),span=Math.max(1e-6,Math.log(ks[0])-Math.log(ks[ks.length-1]));
    let last=-20;const ys=ks.map(k=>(last=Math.max(10+(Math.log(ks[0])-Math.log(k))/span*H,last+15))),height=ys[ys.length-1]+16;
    return `<svg class="ladder-reference" width="116" height="${height}" viewBox="0 0 116 ${height}" aria-label="${L('Marker 条带示意','Schematic marker bands')}"><rect x="3" y="2" width="37" height="${height-4}" rx="4" fill="#eef2f8"/>${ks.map((k,i)=>{
      const ref=(lad.ref||[]).includes(k),marked=candidate===m.ladderId&&m.bands.some(b=>b.bp===k&&b.manual);
      const stepTag=(twoStep===1||twoStep===2)&&selected===k?(twoStep===1?' ①':' ②'):'';
      return `<g data-size="${k}" tabindex="0" role="button" aria-label="${esc(size(k,m))}" aria-pressed="${selected===k}"><rect x="0" y="${ys[i]-7}" width="115" height="15" rx="3" fill="${selected===k?'#dbeafe':'transparent'}"/><rect x="7" y="${ys[i]-(ref?3:2)}" width="29" height="${ref?6:4}" rx="1" fill="${ref?'#d86a22':'#4263eb'}"/><text x="45" y="${ys[i]+4}" font-size="11" fill="#24324a" font-weight="${ref||selected===k?700:400}">${k}${marked?' ✓':''}${stepTag}</text></g>`;
    }).join('')}</svg>`;
  }
  function startTwoPoint(m,fresh=true){
    const lad=G.Ladders.get(m.ladderId);if(!lad||!lad.sizes.length)return;
    closePicker();twoStep=1;twoStepFresh=!!fresh;selected=lad.sizes[0];
    $('modeText').textContent=guideBannerText(m);
    render(true);G.Editor.draw();
  }
  function quickBoxHtml(lad,m){
    const anchors=m.bands.filter(b=>b.manual&&!b.excluded),matched=m.bands.filter(b=>b.matched||b.manual).length;
    const t=tapMode();
    if(twoStep===1||twoStep===2){
      const title=twoStep===1?L('第 1/2 步 · 标首条带（最大）','Step 1/2 · Top band'):L('第 2/2 步 · 标尾条带（最小）','Step 2/2 · Bottom band');
      const desc=twoStep===1
        ?(t?L(`点按黄色泳道上的「${size(selected,m)}」；若该带不可见，先在下方换选可见的最大条带。`,`Tap real ${size(selected,m)} on the yellow lane, or pick another visible top band below.`)
           :L(`点左侧黄色泳道上的「${size(selected,m)}」；若该带不可见，先在下方换选可见的最大条带。`,`Click real ${size(selected,m)} on the yellow lane, or pick another visible top band below.`))
        :(t?L(`✓ 第 1 点已标。再点按「${size(selected,m)}」，其余条带将自动对齐。`,`✓ 1st anchored. Tap ${size(selected,m)} to auto-align all remaining bands.`)
           :L(`✓ 第 1 点已标。再点「${size(selected,m)}」，其余条带将自动对齐。`,`✓ 1st anchored. Click ${size(selected,m)} to auto-align all remaining bands.`));
      return `<div class="marker-quick-box is-active" role="status"><span class="marker-quick-step">${title}</span><p class="marker-quick-hint">${desc}</p><div class="marker-quick-actions"><button type="button" class="btn sm ghost" id="markerTwoPointCancel">${L('退出引导','Exit guide')}</button></div></div>`;
    }
    if(twoStep==='done'){
      return `<div class="marker-quick-box is-done" role="status"><span class="marker-quick-step">${L('✓ 已按首尾 2 点自动对齐','✓ Auto-aligned from 2 ends')}</span><p class="marker-quick-hint">${t?L(`已定位 ${matched}/${m.bands.length} 条带，可继续拖黄线微调或点按“完成”。`,`Located ${matched}/${m.bands.length} bands. Drag yellow lines to fine-tune or tap Done.`):L(`已定位 ${matched}/${m.bands.length} 条带，可继续拖黄线微调或点“完成”。`,`Located ${matched}/${m.bands.length} bands. Drag yellow lines to fine-tune or click Done.`)}</p><div class="marker-quick-actions"><button type="button" class="btn sm" id="markerTwoPointStart">${L('重新首尾校准','Re-align 2 ends')}</button></div></div>`;
    }
    return `<div class="marker-quick-box"><button type="button" class="btn sm primary marker-quick-btn" id="markerTwoPointStart">${anchors.length?L('重新首尾两点对齐','Re-align by 2 ends'):L('首尾两点快速对齐','2-point quick align')}</button><p class="marker-quick-hint">${L('只需标出最大与最小 2 条带，其余自动对齐（也可直接拖黄线）','Mark top & bottom bands to auto-align the rest (or drag yellow lines)')}</p>${anchors.length?`<div class="marker-quick-actions"><span class="marker-quick-hint">${L(`已固定 ${anchors.length} 点`,`${anchors.length} anchored`)}</span><button type="button" class="btn sm ghost" id="markerClearAnchors">${L('清除重标','Reset')}</button></div>`:''}</div>`;
  }
  function render(reset){
    const m=current();if(!m){close();return;}candidate=applied=m.ladderId;const lad=G.Ladders.get(m.ladderId);if(!lad)return;
    const top=reset?0:card.querySelector('.marker-reference-scroll')?.scrollTop||0;
    card.innerHTML=`<div class="marker-ref-head"><b>${L('核对条带','Review bands')}</b><button id="markerReferenceClose">${L('完成','Done')}</button></div>
      <div class="marker-ref-lane">${L('泳道','Lane')} ${m.lane+1} · ${App.gelKind()==='protein'?'kDa':'bp'}</div>
      <p class="marker-ref-model">${esc(lad.name)}</p><button class="btn sm ghost" id="markerReferenceChange">${L('更换型号…','Change ladder…')}</button>
      ${quickBoxHtml(lad,m)}
      <p class="marker-ref-instruction" role="status">${selected!=null?(tapMode()?L(`已选 ${size(selected,m)} → 点按原图实际条带`,`${size(selected,m)} selected → tap its real band`):L(`已选 ${size(selected,m)} → 点原图实际条带`,`${size(selected,m)} selected → click its real band`)):(tapMode()?L('也可直接点按下方大小再点按原图，或拖动黄线微调。','Or tap a size below and tap the band, or drag yellow lines.'):L('也可直接点下方大小再点原图，或拖动黄线微调。','Or pick a size below and click the band, or drag yellow lines.'))}</p>
      <div class="marker-reference-scroll">${diagram(lad,m)}</div>
      <p class="marker-ref-note">${L('★/橙色为参考带；示意间距与真实胶图不同。','Orange marks reference bands. Schematic spacing differs from your gel.')}</p>`;
    card.classList.remove('hidden');card.querySelector('.marker-reference-scroll').scrollTop=top;requestAnimationFrame(layout);
    $('markerReferenceClose').onclick=close;$('markerReferenceChange').onclick=()=>chooseModel(index(m),$('markerReferenceChange'));
    if($('markerTwoPointStart'))$('markerTwoPointStart').onclick=()=>startTwoPoint(m,true);
    if($('markerTwoPointCancel'))$('markerTwoPointCancel').onclick=()=>{twoStep=0;twoStepFresh=false;selected=null;$('modeText').textContent=guideBannerText(m);render();G.Editor.draw();};
    if($('markerClearAnchors'))$('markerClearAnchors').onclick=()=>{m.bands.forEach(b=>{b.manual=false;});twoStep=0;twoStepFresh=false;App.matchMarkers(true,[m]);App.commit();G.Editor.draw();};
    card.querySelectorAll('[data-size]').forEach(el=>{
      const choose=()=>{selected=+el.dataset.size;closePicker();render();$('modeText').textContent=guideBannerText(m);G.Editor.draw();};
      el.onclick=choose;el.onkeydown=e=>{if(!e.isComposing&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.stopPropagation();choose();}};
    });
  }
  function open(mi,band,focus=true){
    const m=S()?.markers[mi];if(!m)return;UI.flushPending();closeLabels();closePicker();active=m;applied=m.ladderId;candidate=G.Ladders.get(m.ladderId)?m.ladderId:App.defaultLadder(App.gelKind());twoStep=0;twoStepFresh=false;selected=band>=0?m.bands[band]?.bp??null:null;
    G.FigEdit.setMode('marker-band');$('modeText').textContent=guideBannerText(m);if(G.Mobile&&UI.isPhone())G.Mobile.setView('raw');render(true);App.selLane=m.lane;
    if(focus)requestAnimationFrame(()=>{if(current()===m){const r=layout();G.Editor.fitMarker(m.lane,card.offsetWidth+18,r.top,r.bottom);}});else G.Editor.draw();
  }
  function assignLane(i,mi){
    if(!S()||!S().lanes[i]||S().lanes[i].hidden){UI.toast(L('请选择未剪除的泳道','Choose a lane that is not cut out'));return false;}
    const used=S().markers.findIndex(m=>m.lane===i);if(mi!=null&&used>=0&&used!==mi){UI.toast(L('这个泳道已经是另一个 Marker','That lane is already another marker'));return false;}
    if(mi==null&&used>=0){App.selLane=i;G.FigEdit.setMode(null);document.querySelector(`.mk-card[data-mi="${used}"] [data-f="ladder"]`)?.focus();return true;}
    if(mi==null){mi=S().markers.length;S().markers.push(App.newMarker(i));}const m=S().markers[mi];if(!m)return false;
    if(m.lane!==i){if(S().lanes[m.lane]?.name==='M')S().lanes[m.lane].name='';m.lane=i;m.bands=[];}
    m.userAssigned=true;delete S().lanes[i].markerExcluded;App.selLane=i;if(!S().lanes[i].name)S().lanes[i].name='M';App.alignMarker(mi);App.commit();G.FigEdit.setMode(null);document.querySelector(`.mk-card[data-mi="${mi}"] [data-f="ladder"]`)?.focus({preventScroll:true});UI.toast(L('已设置 Marker；请核对型号，需要修正时点“核对条带”','Marker set. Check the ladder, then use Review bands if positions need correction.'));return true;
  }
  function pickLane(mi){if(!S())return;UI.flushPending();close();closeLabels();moving=mi??null;G.FigEdit.setMode('marker-lane');if(G.Mobile&&UI.isPhone())G.Mobile.setView('raw');G.Editor.fitCrop();}
  function chooseLane(i){if(assignLane(i,moving))moving=null;}
  function pickAt(x){const lanes=UI.figLanes();if(lanes.length)chooseLane(lanes.reduce((a,b)=>Math.abs(S().lanes[a].x-x)<Math.abs(S().lanes[b].x-x)?a:b));}
  function snap(m,y,free){
    y=E.clamp(y,S().crop.y,S().crop.y+S().crop.h);if(free)return y;
    const tolerance=Math.max(3,8/G.Editor.zoom()),peaks=App.lanePeaks(m.lane).map(p=>p.y+S().crop.y);
    const best=peaks.reduce((a,b)=>Math.abs(b-y)<Math.abs(a-y)?b:a,Infinity);return Math.abs(best-y)<=tolerance?best:y;
  }
  function snapPreview(x,y,free=false){
    const m=current();if(!m||!S()?.lanes[m.lane])return null;
    const c=S().crop;if(y<c.y||y>c.y+c.h)return null;
    if(Math.abs(x-S().lanes[m.lane].x)>Math.max(S().laneHalfW*1.8,(S().lanePitch||40)*0.45))return null;
    return snap(m,y,free);
  }
  function placeBand(m,bp,y,oldBp){
    if(!S().markers.includes(m))return;
    if(twoStep===1&&twoStepFresh){m.bands.forEach(x=>{x.manual=false;});twoStepFresh=false;}
    let b=m.bands.find(b=>b.bp===bp);if(!b){b={bp,ref:(G.Ladders.get(m.ladderId)?.ref||[]).includes(bp)};m.bands.push(b);}
    if(oldBp!=null&&oldBp!==bp){const old=m.bands.find(b=>b.bp===oldBp);if(old)Object.assign(old,{manual:false,matched:false,show:false,excluded:true});}
    Object.assign(b,{y,manual:true,matched:true,show:true});delete b.excluded;delete b.userHidden;m.userAssigned=true;App.matchMarkers(false,[m]);closePicker();
    if(twoStep===1){
      const lad=G.Ladders.get(m.ladderId),nextSize=lad?.sizes.slice().reverse().find(s=>s!==bp);
      if(nextSize!=null){
        twoStep=2;selected=nextSize;App.commit();$('modeText').textContent=guideBannerText(m);G.Editor.draw();
        UI.toast(tapMode()
          ?L(`已标定 ${size(bp,m)}，请继续点按「${size(nextSize,m)}」条带`,`Anchored ${size(bp,m)}; now tap ${size(nextSize,m)}`)
          :L(`已标定 ${size(bp,m)}，请继续点「${size(nextSize,m)}」条带`,`Anchored ${size(bp,m)}; now click ${size(nextSize,m)}`),3000);
        return;
      }
    }
    if(twoStep===2){
      twoStep='done';selected=null;App.commit();$('modeText').textContent=guideBannerText(m);G.Editor.draw();
      UI.toast(tapMode()
        ?L('已按首尾 2 点自动对齐全部条带！可拖动黄线微调或点按“完成”','Auto-aligned all bands from 2 ends! Drag yellow lines to adjust or tap Done.')
        :L('已按首尾 2 点自动对齐全部条带！可拖动黄线微调或点“完成”','Auto-aligned all bands from 2 ends! Drag yellow lines to adjust or click Done.'),3600);
      return;
    }
    selected=null;App.commit();
    $('modeText').textContent=guideBannerText(m);
  }
  function bandPicker(m,y,oldBp){
    closeLabels();bandTarget={marker:m,state:S(),ladderId:m.ladderId};const lad=G.Ladders.get(m.ladderId);if(!lad)return;
    picker.setAttribute('aria-label',L('选择条带大小','Choose band size'));
    picker.innerHTML=`<div class="marker-pop-head">${popTitle(L('这条带的大小','Band size'))}<button class="btn sm ghost" id="markerBandClose" aria-label="${L('关闭','Close')}">×</button></div>
      <div class="marker-size-grid">${lad.sizes.map(bp=>`<button data-band-size="${bp}" class="${bp===oldBp?'selected ':''}${(lad.ref||[]).includes(bp)?'reference':''}">${bp}</button>`).join('')}</div>
      <p class="hint">${L('标出首尾等 2 条带后，其余条带会自动对齐；橙色为参考带。','Mark 2 bands (e.g. top & bottom) to auto-align the rest; orange = reference.')} ${App.gelKind()==='protein'?'kDa':'bp'}</p>
      ${oldBp!=null?`<div class="actions"><button class="btn sm" id="markerBandHide">${L('隐藏标签','Hide label')}</button><button class="btn sm danger" id="markerBandDelete">${L('删除标记','Delete mark')}</button></div>`:''}`;
    const q=G.Editor.toScr(S().lanes[m.lane].x,y),r=$('editor').getBoundingClientRect();place(picker,{right:r.left+q.x,top:r.top+q.y});$('markerBandClose').onclick=closePicker;
    picker.querySelectorAll('[data-band-size]').forEach(b=>b.onclick=()=>placeBand(m,+b.dataset.bandSize,y,oldBp));
    if($('markerBandHide'))$('markerBandHide').onclick=()=>{const b=m.bands.find(b=>b.bp===oldBp);b.show=false;b.userHidden=true;closePicker();App.commit();};
    if($('markerBandDelete'))$('markerBandDelete').onclick=()=>{App.removeMarkerBand(index(m),oldBp);closePicker();App.commit();UI.toast(L('标记已删除，可撤销','Mark deleted; undo is available'));};
  }
  function point(x,y,free=false){
    const m=current();if(!m)return;if(candidate!==m.ladderId){UI.toast(L('先使用预览型号，再校准条带','Apply the previewed ladder before calibration'));return;}
    if(Math.abs(x-S().lanes[m.lane].x)>Math.max(S().laneHalfW*1.8,(S().lanePitch||40)*0.45)){UI.toast(tapMode()?L('请点按当前黄色 Marker 泳道；换泳道请在“设置”中更换','Tap the active yellow marker lane; change lanes in Settings'):L('请点当前黄色 Marker 泳道；换泳道请点左侧“换泳道”','Click the active yellow marker lane; use Change lane to select another'));return;}
    y=snap(m,y,free);if(selected!=null)placeBand(m,selected,y);else bandPicker(m,y,null);
  }
  function editBand(mi,bi){const m=S()?.markers[mi],b=m?.bands[bi];if(!b)return;open(mi,null,false);bandPicker(m,b.y,b.bp);}
  function bindBandChecks(m){
    labels.querySelectorAll('[data-visible-size]').forEach(cb=>cb.onchange=()=>{const b=m.bands.find(b=>b.bp===+cb.dataset.visibleSize);if(!b)return;b.show=cb.checked;if(cb.checked)delete b.userHidden;else b.userHidden=true;App.commit();});
  }
  function paintBandChecks(m){
    const box=labels.querySelector('.marker-pop-bands');if(!box)return;
    box.dataset.unit=m.unit||'';
    box.innerHTML=m.bands.map(b=>`<label class="switch"><input type="checkbox" data-visible-size="${b.bp}" ${b.show?'checked':''} ${b.excluded?'disabled':''}>${esc(G.Ladders.fmt(b.bp,m.unit))}</label>`).join('');
    bindBandChecks(m);
  }
  function labelPopover(mi,bi,anchor){
    const m=S()?.markers[mi];if(!m)return;const at=(anchor||$('preview')).getBoundingClientRect();UI.flushPending();closePicker();closeLabels();const bp=m.bands[bi]?.bp;labelTarget={marker:m,state:S(),bp,ladderId:m.ladderId};
    labels.setAttribute('aria-label',L('Marker 标签与显示设置','Marker label and display settings'));
    labels.innerHTML=`<div class="marker-pop-head">${popTitle(L('Marker · 泳道','Marker · lane')+' '+(m.lane+1))}<button class="btn sm ghost" id="markerPopClose" aria-label="${L('关闭','Close')}">×</button></div>
      <label class="inline-label">${L('全部 Marker 字号','All Marker sizes')} <input id="markerPopPt" class="num" type="number" min="4" max="14" step="0.5" value="${S().style.markerPt||''}" placeholder="${S().style.fontPt}"> pt</label>
      ${G.FigEdit.weightField('markerPopWeight', m.weight)}
      ${G.FigEdit.colorField('markerPopColor',m.color,L('此 Marker 颜色','This marker colour'))}
      ${bp!=null?G.FigEdit.colorField('markerBandColor',m.bands[bi].color,L('所选大小颜色','Selected size colour'),L('跟随此 Marker','Follow this marker')):''}
      ${bp!=null?`<div class="marker-selected-actions"><b id="markerSelSize">${esc(size(bp,m))}</b><button class="btn sm" id="markerHideOne">${L('隐藏标签','Hide label')}</button><button class="btn sm danger" id="markerDeleteOne">${L('删除标记','Delete mark')}</button></div>`:''}
      <div class="marker-pop-options"><label>${L('单位','Unit')}<select id="markerPopUnit">${UI.markerUnitOptions(App.gelKind())}</select></label><label>${L('标签位置','Label side')}<select id="markerPopSide"><option value="auto">${L('自动','Auto')}</option><option value="left">${L('左','Left')}</option><option value="right">${L('右','Right')}</option></select></label></div>
      <p class="hint">${L('勾选只控制显示，隐藏仍保留校准；删除会移除该定位点。','Visibility keeps calibration; Delete removes the anchor too.')}</p>
      <div class="marker-pop-bands" data-unit="${esc(m.unit||'')}">${m.bands.map(b=>`<label class="switch"><input type="checkbox" data-visible-size="${b.bp}" ${b.show?'checked':''} ${b.excluded?'disabled':''}>${esc(G.Ladders.fmt(b.bp,m.unit))}</label>`).join('')}</div>
      <div class="actions"><button class="btn sm" id="markerPopGuide">${L('定位条带 / 图例','Locate bands / reference')}</button><button class="btn sm danger" id="markerRemoveLane">${L('取消此 Marker','Remove marker role')}</button></div>`;
    place(labels,at);$('markerPopClose').onclick=closeLabels;$('markerPopUnit').value=m.unit;$('markerPopSide').value=m.side;$('markerPopWeight').value=String(m.weight||400);
    $('markerPopPt').onchange=e=>{S().style.markerPt=e.target.value===''?null:E.clamp(+e.target.value||7,4,14);App.commit();};
    $('markerPopWeight').onchange=e=>{const w=+e.target.value;if(w===400)delete m.weight;else m.weight=w;App.commit();};
    G.FigEdit.bindColor('markerPopColor',m,true);
    if(bp!=null)G.FigEdit.bindColor('markerBandColor',()=>m.bands.find(b=>b.bp===bp),true);
    $('markerPopUnit').onchange=e=>{m.unit=e.target.value;App.commit();};$('markerPopSide').onchange=e=>{m.side=e.target.value;App.commit();};
    bindBandChecks(m);
    if($('markerHideOne'))$('markerHideOne').onclick=()=>{const b=m.bands.find(b=>b.bp===bp);b.show=!b.show;if(b.show)delete b.userHidden;else b.userHidden=true;App.commit();};
    if($('markerDeleteOne'))$('markerDeleteOne').onclick=()=>{App.removeMarkerBand(index(m),bp);App.commit();UI.toast(L('标记已删除，Ctrl/⌘+Z 可撤销','Mark deleted; Ctrl/⌘+Z undoes it'));};
    $('markerPopGuide').onclick=()=>open(index(m),bi);
    $('markerRemoveLane').onclick=()=>{App.removeMarker(index(m));closeLabels();App.commit();UI.toast(L('已取消 Marker，自动识别会尊重这个选择；可撤销','Marker role removed; detection respects this choice. Undo is available.'));};
    syncLabels();
  }
  function syncLabels(){
    if(!labelTarget)return;const m=labelTarget.marker;if(S()!==labelTarget.state||!S().markers.includes(m)||m.ladderId!==labelTarget.ladderId){closeLabels();return;}
    // labels inside the popover follow the current unit (bp / kb / kDa / inline / none)
    const bandsBox=labels.querySelector('.marker-pop-bands');
    if(bandsBox&&bandsBox.dataset.unit!==(m.unit||''))paintBandChecks(m);
    if($('markerSelSize')&&labelTarget.bp!=null)$('markerSelSize').textContent=size(labelTarget.bp,m);
    if($('markerPopUnit')&&$('markerPopUnit').value!==m.unit)$('markerPopUnit').value=m.unit;
    if($('markerPopSide')&&$('markerPopSide').value!==m.side)$('markerPopSide').value=m.side;
    labels.querySelectorAll('[data-visible-size]').forEach(cb=>{const b=m.bands.find(b=>b.bp===+cb.dataset.visibleSize);cb.checked=!!b?.show;cb.disabled=!b||!!b.excluded;cb.parentElement.classList.toggle('is-deleted',!b||!!b.excluded);});
    for(const [id,value] of [['markerPopColor',m.color],['markerBandColor',m.bands.find(b=>b.bp===labelTarget.bp)?.color]]){
      const el=$(id);if(el){el.value=value==='red'?'red':'';el.classList.toggle('is-red',value==='red');}
    }
    if($('markerHideOne')){const b=m.bands.find(b=>b.bp===labelTarget.bp);$('markerHideOne').textContent=b?.show?L('隐藏标签','Hide label'):L('显示标签','Show label');$('markerHideOne').disabled=!b||!!b.excluded;$('markerDeleteOne').disabled=!b||!!b.excluded;}
  }
  App.on(w=>{
    if(w==='loaded'){closeModel(false);close();closeLabels();popPositions.clear();moving=null;if(App.mode==='marker-lane')G.FigEdit.setMode(null);return;}
    if(w==='change'){if(modelTarget&&!validModelTarget())closeModel(false);if(bandTarget&&(S()!==bandTarget.state||!S().markers.includes(bandTarget.marker)||bandTarget.marker.ladderId!==bandTarget.ladderId))closePicker();
      if(active){const m=current();if(!m)close();else{
        // the active ladder was deleted/changed elsewhere (e.g. deleting a custom Marker falls back):
        // drop stale pending calibration choices instead of pointing at sizes of the old ladder
        if(applied&&applied!==m.ladderId||!G.Ladders.get(m.ladderId)){selected=null;twoStep=0;twoStepFresh=false;closePicker();if(App.mode==='marker-band'&&$('modeText'))$('modeText').textContent=guideBannerText(m);}
        render();
      }}syncLabels();}
  });
  [picker,labels].forEach(pop=>pop.addEventListener('keydown',e=>{e.stopPropagation();if(e.isComposing)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!['text','number'].includes(e.target.type)){e.preventDefault();e.shiftKey?App.redo():App.undo();return;}if(e.key==='Escape')pop===picker?closePicker():closeLabels();}));
  card.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){e.stopPropagation();close();}});
  // Escape must close a floating band/label panel even when focus moved outside it (e.g. to the
  // figure or the raw canvas). Capture first; panels' own keydown handles in-panel Escape.
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||e.keyCode===229||e.defaultPrevented)return;
    if(UI.modalOpen&&UI.modalOpen())return;
    if(picker.contains(e.target)||labels.contains(e.target))return;
    if(!picker.classList.contains('hidden')){e.preventDefault();e.stopPropagation();closePicker();return;}
    if(!labels.classList.contains('hidden')){e.preventDefault();e.stopPropagation();closeLabels();}
  },true);
  document.addEventListener('pointerdown',e=>{if(!picker.contains(e.target))closePicker();if(!labels.contains(e.target))closeLabels();},true);
  G.I18N.onChange(()=>{closeModel(false);closePicker();closeLabels();if(current()){render();refreshBanner();}});
  G.MarkerUI={open,close,layout,refreshBanner,labelPopover,chooseModel,applyModel,pickLane,chooseLane,pickAt,assignLane,point,editBand,snapPreview,
    pendingSize:()=>selected!=null,
    pendingLabel:()=>(selected!=null&&current()?size(selected,current()):null),
    activeLane:()=>current()?.lane??-1,
    twoStep:()=>twoStep,
    modeChanged(mode){if(mode!=='marker-band'){card.classList.add('hidden');selected=null;twoStep=0;twoStepFresh=false;closePicker();active=null;}}};
})(window);
