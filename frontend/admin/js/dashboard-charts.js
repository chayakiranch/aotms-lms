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

  function stepFor(value, minimum = 1) {
    const target = Math.max(minimum, value / 4);
    const magnitude = Math.pow(10, Math.floor(Math.log10(target)));
    const multiplier = [1, 2, 2.5, 5, 10].find(n => n * magnitude >= target);
    return Math.max(minimum, multiplier * magnitude);
  }

  function empty(container, title, description) {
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

  function chart(container, list, min, max, step, title, formatter, money = false) {
    const availableWidth = Math.max(280, Math.floor(container.clientWidth || 560));
    const wide = !money && list.length > 32;
    const width = wide ? Math.max(availableWidth, list.length * 12 + 76) : availableWidth;
    const height = 270;
    const left = money ? 60 : 32, right = 12, top = 22, bottom = 38;
    const plotWidth = width - left - right, plotHeight = height - top - bottom;
    const slot = plotWidth / list.length;
    const x = i => left + (i + .5) * slot;
    const y = value => top + (max - value) / (max - min) * plotHeight;
    const wrap = node('div', '', 'dash-chart-wrap');
    const scroll = node('div', '', 'dash-chart-scroll');
    const svg = svgNode('svg', {viewBox:`0 0 ${width} ${height}`,class:'dash-svg-chart',role:'img','aria-label':title});
    if (wide) svg.style.minWidth = width + 'px';
    const tooltip = node('div', '', 'dash-chart-tooltip');tooltip.hidden = true;
    for (let value = min; value <= max + step / 100; value += step) {
      const coord = y(value);
      svg.append(svgNode('line',{x1:left,x2:width-right,y1:coord,y2:coord,class:Math.abs(value)<step/100?'dash-zero-line':'dash-grid-line'}));
      const label=svgNode('text',{x:left-8,y:coord+4,'text-anchor':'end',class:'dash-axis-label'});
      label.textContent=formatter(value);svg.append(label);
    }
    const labelCount=Math.max(2,Math.floor(plotWidth/68));
    const labelStep=Math.max(1,Math.ceil(list.length/labelCount));
    list.forEach((item,i)=>{
      if(i%labelStep!==0&&i!==list.length-1)return;
      if(i===list.length-1&&i%labelStep!==0&&i%labelStep<labelStep/2)return;
      const label=svgNode('text',{x:x(i),y:height-10,'text-anchor':'middle',class:'dash-axis-label'});
      label.textContent=item.label;svg.append(label);
    });
    scroll.append(svg);wrap.append(scroll,tooltip);container.replaceChildren(wrap);
    function bar(i,value,offset,barWidth,css) {
      if(value===0)return;
      const zero=y(0),end=y(value);
      svg.append(svgNode('rect',{x:x(i)+offset-barWidth/2,y:Math.min(zero,end),width:barWidth,height:Math.abs(end-zero),rx:Math.min(3,barWidth/3),class:css}));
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
    return {svg,x,y,slot,bar,interaction,left,right:width-right};
  }

  function renderLearnerGrowthChart(container, series, granularity) {
    const list=Array.isArray(series)?series:[];
    if(!list.some(item=>number(item.registrations)||number(item.previousRegistrations))){
      empty(container,'No learner registrations in this period','New registrations will appear here automatically.');return;
    }
    const largest=Math.max(...list.map(item=>Math.max(number(item.registrations),number(item.previousRegistrations))));
    const step=Math.ceil(stepFor(largest));
    const max=Math.max(step,Math.ceil(largest/step)*step);
    const graph=chart(container,list,0,max,step,'Learner registrations by '+granularity,v=>integer.format(v));
    const barWidth=Math.min(19,graph.slot*.32),offset=barWidth*.6;
    list.forEach((item,i)=>{
      graph.bar(i,number(item.registrations),-offset,barWidth,'dash-bar-cur');
      graph.bar(i,number(item.previousRegistrations),offset,barWidth,'dash-bar-prev');
    });
    list.forEach((item,i)=>graph.interaction(i,`${item.label}: ${item.registrations} registrations; previous ${item.previousRegistrations}`,[['strong',item.label],['span','Selected period: '+integer.format(number(item.registrations))],['span',`Previous period${item.previousLabel?' ('+item.previousLabel+')':''}: ${integer.format(number(item.previousRegistrations))}`]]));
    container.append(legend([['Selected period','cur'],['Previous period','prev']]));
  }

  function renderRevenueChart(container, series, formatMoney) {
    const list=Array.isArray(series)?series:[];
    if(!list.some(item=>number(item.grossMinor)||number(item.refundMinor)||number(item.netMinor))){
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
      value => Math.abs(value) >= 100000 ? compactMoney.format(value / 100) : formatMoney(value), true);

    // Each step records the total after its bucket. Flat segments represent no change.
    const zero = graph.y(0);
    let line = `M ${graph.left} ${zero}`;
    cumulative.forEach((value, index) => {
      line += ` H ${graph.x(index)} V ${graph.y(value)}`;
    });
    line += ` H ${graph.right}`;
    const area = `${line} V ${zero} H ${graph.left} Z`;
    graph.svg.append(svgNode('path', {d:area,class:'dash-revenue-area'}));
    graph.svg.append(svgNode('path', {d:line,fill:'none',class:'dash-revenue-step'}));
    graph.svg.append(svgNode('circle',{cx:graph.right,cy:graph.y(cumulative.at(-1)),r:3.5,class:'dash-revenue-end'}));

    list.forEach((item,index) => {
      const total = cumulative[index];
      graph.interaction(index,
        `${item.label}: cumulative net revenue ${formatMoney(total)}, gross ${formatMoney(item.grossMinor)}, refunds ${formatMoney(item.refundMinor)}`,
        [['strong',item.label],['span','Cumulative net: '+formatMoney(total)],
         ['span','Period net: '+formatMoney(item.netMinor)],['small','Gross: '+formatMoney(item.grossMinor)],
         ['small','Refunds: '+formatMoney(item.refundMinor)],['small',`${integer.format(number(item.orders))} paid orders`]]);
    });
    const summary = node('div', '', 'dash-revenue-chart-summary');
    summary.append(node('strong', formatMoney(cumulative.at(-1))), node('span', 'Cumulative net revenue'));
    container.prepend(summary);
    container.append(legend([['Cumulative net revenue','net-area']]));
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
