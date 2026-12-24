/* Accessible chart renderers for the admin Overview. */
(() => {
  const node = (tag, text = '', cls = '') => {
    const element = document.createElement(tag);
    element.textContent = text;
    if (cls) element.className = cls;
    return element;
  };
  const svgNode = (tag, attrs = {}) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
    return element;
  };
  const number = value => Number(value) || 0;
  const integer = new Intl.NumberFormat();
  const compactMoney = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',notation:'compact',maximumFractionDigits:1});
  const transitions = new WeakMap();
  const chartSizes = new WeakMap();
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mix = (a, b, t) => a + (b - a) * t;
  const sampleIndex = (index, count, length) => count <= 1 ? 0 : Math.round(index * (length - 1) / (count - 1));

  function animate(container, draw) {
    const previous = transitions.get(container);
    if (previous?.frame) cancelAnimationFrame(previous.frame);
    const state = { visual: previous?.visual, frame: 0 };
    transitions.set(container, state);
    const start = performance.now();
    const duration = reducedMotion() ? 0 : 550;
    const tick = now => {
      const progress = duration ? Math.min(1, Math.max(0, (now - start) / duration)) : 1;
      const eased = 1 - Math.pow(1 - progress, 3);
      state.visual = draw(eased);
      if (progress < 1) state.frame = requestAnimationFrame(tick);
      else state.frame = 0;
    };
    tick(start);
  }

  const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => {
    for (const {target:container} of entries) {
      const record=chartSizes.get(container);
      if (!record) continue;
      const width=Math.round(container.clientWidth);
      if (!width || Math.abs(width-record.width)<2) continue;
      record.width=width;
      clearTimeout(record.timer);
      record.timer=setTimeout(()=>record.render(),120);
    }
  });

  function watchSize(container, render) {
    if (!resizeObserver) return;
    let record=chartSizes.get(container);
    if (!record) {
      record={width:Math.round(container.clientWidth),timer:0,render};
      chartSizes.set(container,record);
      resizeObserver.observe(container);
    } else {
      record.render=render;
      record.width=Math.round(container.clientWidth);
    }
  }

  function stepFor(value, minimum = 1) {
    const target = Math.max(minimum, value / 4);
    const magnitude = Math.pow(10, Math.floor(Math.log10(target)));
    const multiplier = [1, 2, 2.5, 5, 10].find(n => n * magnitude >= target);
    return Math.max(minimum, multiplier * magnitude);
  }

  function empty(container, title, description) {
    const previous = transitions.get(container);
    if (previous?.frame) cancelAnimationFrame(previous.frame);
    transitions.delete(container);
    const message = node('div', '', 'dash-chart-empty');
    message.append(node('strong', title), node('p', description));
    container.replaceChildren(message);
  }

  function legend(entries) {
    const box = node('div', '', 'dash-chart-legend');
    for (const [label, kind] of entries) {
      const item = node('span', label);
      item.prepend(node('i', '', 'legend-dot ' + kind));
      box.append(item);
    }
    return box;
  }

  function chart(container, list, min, max, step, title, formatter, money = false, daily = false) {
    const availableWidth = Math.max(280, Math.floor(container.clientWidth || 560));
    const wide = !money && list.length > 32;
    const width = wide ? Math.max(availableWidth, list.length * 12 + 76) : availableWidth;
    const height = 270;
    const left = money ? 60 : 32, right = 12, top = 22, bottom = 38;
    const plotWidth = width - left - right, plotHeight = height - top - bottom;
    const slot = plotWidth / list.length;
    const x = i => left + (i + .5) * slot;
    const y = value => top + (max - value) / (max - min) * plotHeight;
    const previousAxes = container.querySelector('.dash-chart-axes')?.cloneNode(true);
    const wrap = node('div', '', 'dash-chart-wrap');
    const scroll = node('div', '', 'dash-chart-scroll');
    const svg = svgNode('svg', {viewBox:`0 0 ${width} ${height}`,class:'dash-svg-chart',role:'img','aria-label':title});
    if (wide) svg.style.minWidth = width + 'px';
    const tooltip = node('div', '', 'dash-chart-tooltip');tooltip.hidden = true;
    const axes = svgNode('g', {class:'dash-chart-axes','aria-hidden':'true'});
    for (let value = min; value <= max + step / 100; value += step) {
      const coord = y(value);
      axes.append(svgNode('line',{x1:left,x2:width-right,y1:coord,y2:coord,class:Math.abs(value)<step/100?'dash-zero-line':'dash-grid-line'}));
      const label=svgNode('text',{x:left-8,y:coord+4,'text-anchor':'end',class:'dash-axis-label'});
      label.textContent=formatter(value);axes.append(label);
    }
    const labelCount=daily && list.length === 7 ? 7 : Math.max(2,Math.floor(plotWidth/68));
    const labelStep=Math.max(1,Math.ceil(list.length/labelCount));
    list.forEach((item,i)=>{
      if(i%labelStep!==0&&i!==list.length-1)return;
      if(i===list.length-1&&i%labelStep!==0&&i%labelStep<labelStep/2)return;
      const label=svgNode('text',{x:x(i),y:height-10,'text-anchor':'middle',class:'dash-axis-label'});
      label.textContent=daily && list.length === 7 && item.bucket
        ? new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(new Date(item.bucket))
        : item.label;
      axes.append(label);
    });
    let oldAxes = null;
    if (previousAxes && !reducedMotion()) {
      oldAxes = previousAxes;
      oldAxes.setAttribute('class', 'dash-chart-axes-old');
      oldAxes.setAttribute('pointer-events', 'none');
      svg.append(oldAxes);
    }
    svg.append(axes);
    function fadeAxes(t) {
      if (!oldAxes) return;
      axes.setAttribute('opacity', String(t));
      oldAxes.setAttribute('opacity', String(1 - t));
      if (t === 1) { oldAxes.remove(); oldAxes = null; axes.removeAttribute('opacity'); }
    }
    scroll.append(svg);wrap.append(scroll,tooltip);container.replaceChildren(wrap);
    function bar(i,value,offset,barWidth,css) {
      const zero=y(0),end=y(value);
      const box={x:x(i)+offset-barWidth/2,y:Math.min(zero,end),width:barWidth,height:Math.abs(end-zero)};
      const rect=svgNode('rect',{...box,rx:Math.min(3,barWidth/3),class:css});
      svg.append(rect);
      return {rect,box};
    }
    function interaction(i,description,lines) {
      const hit=svgNode('rect',{x:left+i*slot,y:top,width:slot,height:plotHeight,rx:3,tabindex:0,class:'dash-hit-zone','aria-label':description});
      const show=()=>{
        tooltip.replaceChildren(...lines.map(([tag,text])=>node(tag,text)));
        tooltip.hidden=false;
        const rect=svg.getBoundingClientRect(),outer=wrap.getBoundingClientRect();
        const midpoint=rect.left-outer.left+x(i)/width*rect.width;
        const half=tooltip.offsetWidth/2;
        tooltip.style.left=Math.max(half+4,Math.min(outer.width-half-4,midpoint))+'px';
      };
      const hide=()=>{tooltip.hidden=true;};
      hit.addEventListener('mouseenter',show);hit.addEventListener('focus',show);
      hit.addEventListener('mouseleave',hide);hit.addEventListener('blur',hide);
      svg.append(hit);
    }
    return {svg,x,y,slot,bar,interaction,left,right:width-right,width,fadeAxes};
  }

  function renderLearnerGrowthChart(container, series, granularity) {
    watchSize(container,()=>renderLearnerGrowthChart(container,series,granularity));
    const list=Array.isArray(series)?series:[];
    if(!list.length){
      empty(container,'No learner registrations in this period','New registrations will appear here automatically.');return;
    }
    const largest=Math.max(...list.map(item=>Math.max(number(item.registrations),number(item.previousRegistrations))));
    const step=Math.ceil(stepFor(largest));
    const max=Math.max(step,Math.ceil(largest/step)*step);
    const graph=chart(container,list,0,max,step,'Learner registrations by '+granularity,v=>integer.format(v),false,granularity==='day');
    const barWidth=Math.min(19,graph.slot*.32),offset=barWidth*.6;
    const bars=[];
    list.forEach((item,i)=>{
      bars.push(graph.bar(i,number(item.registrations),-offset,barWidth,'dash-bar-cur'));
      bars.push(graph.bar(i,number(item.previousRegistrations),offset,barWidth,'dash-bar-prev'));
    });
    const prior=transitions.get(container)?.visual;
    const used=new Set();
    const from=bars.map(({box},i)=>{
      if (prior?.kind !== 'bars') return {...box,y:graph.y(0),height:0};
      const oldIndex=Math.min(prior.boxes.length/2-1,Math.floor((Math.floor(i/2)+.5)*prior.boxes.length/2/list.length));
      const key=oldIndex*2+i%2;
      const duplicate=used.has(key);
      used.add(key);
      const old=prior.boxes[key];
      const scale=graph.width/prior.width;
      return {...old,x:old.x*scale,width:old.width*scale,duplicate};
    });
    const departing=[];
    if (prior?.kind==='bars') {
      prior.boxes.forEach((box,i)=>{
        if (used.has(i)) return;
        const index=Math.min(list.length-1,Math.floor((Math.floor(i/2)+.5)*list.length/(prior.boxes.length/2)));
        const target=bars[index*2+i%2].box, scale=graph.width/prior.width;
        const rect=svgNode('rect',{class:i%2?'dash-bar-prev':'dash-bar-cur',rx:3});
        graph.svg.insertBefore(rect,bars[0].rect);
        departing.push({rect,from:{...box,x:box.x*scale,width:box.width*scale},target});
      });
    }
    animate(container,t=>{
      const boxes=bars.map(({rect,box},i)=>{
        const current={};
        for(const key of ['x','y','width','height']) {
          current[key]=mix(from[i][key],box[key],t);
          rect.setAttribute(key,String(current[key]));
        }
        rect.setAttribute('fill-opacity',String(from[i].duplicate ? t : 1));
        return current;
      });
      for(const ghost of departing) {
        if(t===1) { ghost.rect.remove(); continue; }
        const box={
          x:mix(ghost.from.x,ghost.target.x,t),
          y:mix(ghost.from.y,graph.y(0),t),
          width:mix(ghost.from.width,ghost.target.width,t),
          height:ghost.from.height*(1-t),
          'fill-opacity':1-t
        };
        for(const [key,value] of Object.entries(box)) ghost.rect.setAttribute(key,String(value));
      }
      graph.fadeAxes(t);
      return {kind:'bars',boxes,width:graph.width};
    });
    list.forEach((item,i)=>graph.interaction(i,`${item.label}: ${item.registrations} registrations; previous ${item.previousRegistrations}`,[['strong',item.label],['span','Selected period: '+integer.format(number(item.registrations))],['span',`Previous period${item.previousLabel?' ('+item.previousLabel+')':''}: ${integer.format(number(item.previousRegistrations))}`]]));
    container.append(legend([['Selected period','cur'],['Previous period','prev']]));
  }

  function renderRevenueChart(container, series, formatMoney, daily = false) {
    watchSize(container,()=>renderRevenueChart(container,series,formatMoney,daily));
    const list=Array.isArray(series)?series:[];
    if(!list.length){
      empty(container,'No revenue transactions in this period','Paid orders and refunds will appear here.');return;
    }
    let running = 0;
    const cumulative = list.map(item => {
      running += number(item.netMinor);
      return running;
    });
    const highest = Math.max(0, ...cumulative);
    const lowest = Math.min(0, ...cumulative);
    const step = Math.ceil(stepFor(highest - lowest, 1));
    const min = Math.floor(lowest / step) * step;
    const max = highest === 0 ? (lowest === 0 ? step : 0) : Math.ceil(highest / step) * step;
    const graph = chart(container, list, min, max, step,
      'Cumulative net revenue over the selected period',
      value => Math.abs(value) >= 100000 ? compactMoney.format(value / 100) : formatMoney(value), true, daily);

    const zero = graph.y(0);
    const area=svgNode('path',{class:'dash-revenue-area'});
    const line=svgNode('path',{fill:'none',class:'dash-revenue-step'});
    const end=svgNode('circle',{cx:graph.right,r:3.5,class:'dash-revenue-end'});
    graph.svg.append(area,line,end);

    list.forEach((item,index) => {
      const total = cumulative[index];
      graph.interaction(index,
        `${item.label}: cumulative net revenue ${formatMoney(total)}, gross ${formatMoney(item.grossMinor)}, refunds ${formatMoney(item.refundMinor)}`,
        [['strong',item.label],['span','Cumulative net: '+formatMoney(total)],
         ['span','Period net: '+formatMoney(item.netMinor)],['small','Gross: '+formatMoney(item.grossMinor)],
         ['small','Refunds: '+formatMoney(item.refundMinor)],['small',`${integer.format(number(item.orders))} paid orders`]]);
    });
    const summary = node('div', '', 'dash-revenue-chart-summary');
    const amount=node('strong');
    const total=cumulative.at(-1);
    amount.setAttribute('aria-label',formatMoney(total));
    summary.append(amount, node('span', 'Cumulative net revenue'));
    container.prepend(summary);
    container.append(legend([['Cumulative net revenue','net-area']]));
    const prior=transitions.get(container)?.visual;
    const from=prior?.kind==='revenue' ? prior : null;
    const target=cumulative.map((value,i)=>({x:graph.x(i),y:graph.y(value)}));
    const count=Math.max(from?.points.length || 0,target.length);
    const pointsTo=Array.from({length:count},(_,i)=>target[sampleIndex(i,count,target.length)]);
    const initial=pointsTo.map((point,i)=>{
      if (!from) return {...point,y:zero};
      const old=from.points[sampleIndex(i,count,from.points.length)];
      return {x:old.x*graph.width/from.width,y:old.y};
    });
    animate(container,t=>{
      const baseline=mix(from?.zero ?? zero,zero,t);
      const points=pointsTo.map((point,i)=>({
        x:mix(initial[i].x,point.x,t),
        y:mix(initial[i].y,point.y,t)
      }));
      let path=`M ${graph.left} ${baseline}`;
      for(const point of points) path+=` H ${point.x} V ${point.y}`;
      path+=` H ${graph.right}`;
      line.setAttribute('d',path);
      area.setAttribute('d',`${path} V ${baseline} H ${graph.left} Z`);
      end.setAttribute('cy',String(points.at(-1).y));
      const value=mix(from?.value ?? 0,total,t);
      amount.textContent=formatMoney(Math.round(value));
      graph.fadeAxes(t);
      return {kind:'revenue',points:t===1?target:points,zero:baseline,value,width:graph.width};
    });
  }

  function progress(rate,label) {
    const bar=node('progress','','dash-stat-progress');bar.max=100;bar.value=Math.max(0,Math.min(100,number(rate)));bar.setAttribute('aria-label',label);return bar;
  }

  function passDonut(pass) {
    const total=number(pass.total);
    const percent=total?100*number(pass.passed)/total:0;
    const ring=node('div','','dash-pass-donut');ring.style.setProperty('--pass-angle',percent+'%');
    ring.setAttribute('role','img');ring.setAttribute('aria-label',total?`${pass.passed} of ${pass.total} attempts passed`:'No assessment attempts in this period');
    ring.append(node('span',total?`${pass.ratePercent ?? Math.round(percent)}%`:'—'));
    return ring;
  }

  function rankBar(value, maximum, negativeMaximum = 0) {
    const track=node('div','','dash-rank-track');track.setAttribute('aria-hidden','true');
    const span=maximum+negativeMaximum;
    const fill=node('span','','dash-rank-fill');
    const origin=span?negativeMaximum/span*100:0;
    const extent=span?Math.abs(value)/span*100:0;
    fill.style.left=(value<0?origin-extent:origin)+'%';fill.style.width=extent+'%';
    if(value<0)fill.classList.add('negative');
    if(negativeMaximum>0){const marker=node('i','','dash-rank-zero');marker.style.left=origin+'%';track.append(marker);}
    track.append(fill);return track;
  }

  window.AdminDashboardCharts={renderLearnerGrowthChart,renderRevenueChart,progress,passDonut,rankBar};
})();
