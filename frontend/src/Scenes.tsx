/* 用同一片山谷的三幅场景标记能耗、终端燃烧和电热生产。 */
function Turbine({x,y,s,a}:{x:number;y:number;s:number;a:number}){
  return <g transform={`translate(${x},${y}) scale(${s})`}>
    <path fill="currentColor" d="M-1.3 0h2.6L3.2 94h-6.4Z"/>
    <path fill="white" opacity=".62" d="M-1.3 0h1.1l-.3 94h-2.7Z"/>
    <g transform={`rotate(${a})`}>{[0,120,240].map(t=><path key={t} fill="currentColor" transform={`rotate(${t})`} d="M0 2C-2-8-4-14-2-24L0-58Q4-29 3-20Z"/>)}</g>
    <circle r="3.7" fill="white"/><circle r="2.4" fill="currentColor"/>
  </g>
}
function Pylon({x,y,s}:{x:number;y:number;s:number}){
  return <g transform={`translate(${x} ${y}) scale(${s})`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
    <path d="M-18 112L-5 50l4-49h2l4 49 13 62M-3 17l-13 7h32L3 17M-4 34l-18 8h44L4 34M-6 55l-20 6h52L6 55M-7 61l14 8-17 12 24 16-31 15M7 61l-14 8 17 12-24 16 31 15M-5 52 4 40-3 26 2 15M5 52-4 40 3 26-2 15"/>
  </g>
}
function City() {
  return <g>
    <g opacity=".46" fill="currentColor">{[34,42,23,40,67,52,36,25,53,52,31,22].map((h,i)=><rect key={i} x={90+i*14} y={146-h} width={i===4?17:13} height={h}/>)}</g>
    <g fill="url(#glass)">
      <path d="M177 140V45l21-10v105ZM203 140V59h13v81ZM148 140V80l22-6v66ZM124 140V96h17v44ZM222 140V68l15 7v65Z"/>
    </g>
    <path stroke="currentColor" strokeWidth="1.1" d="M192 39V26m2 13v-8m15 28v-6"/>
    <path d="M198 35l8 9v94h-8ZM170 74l6 5v56h-6ZM141 96l5 5v36h-5Z" fill="currentColor"/>
    <g stroke="white" strokeWidth=".9" opacity=".65">
      {[0,1,2,3,4].map(i=><path key={i} d={`M${179+i*4} ${47-i*2}v75M${150+i*4} ${81-i}v43`}/>)}
      {Array.from({length:12},(_,i)=><path key={i} d={`M207 ${63+i*5}h7M124 ${100+i*3}h15M222 ${79+i*4}l14 4`}/>)}
    </g>
  </g>
}
export function Scene({kind}:{kind:number}) {
  const id='art'+kind
  return <svg className="scene" viewBox="0 0 248 164" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
    <defs>
      <linearGradient id={id} x2="1" y2=".4"><stop stopColor="currentColor" stopOpacity=".1"/><stop offset="1" stopColor="currentColor" stopOpacity=".85"/></linearGradient>
      {kind===1&&<linearGradient id="glass" x2="0" y2="1"><stop stopColor="currentColor"/><stop offset="1" stopColor="currentColor" stopOpacity=".3"/></linearGradient>}
    </defs>
    <circle fill="white" opacity=".7" cx={kind===1?160:196} cy={kind===2?67:62} r="27"/>
    <path fill="white" opacity=".6" d="M67 83q2-6 10-5 13-16 22-3 10-1 15 7Z M201 36q7-5 12-4 11-8 20 0l12 4Z"/>
    <g fill="none" stroke="currentColor" opacity=".63" strokeLinecap="round" strokeWidth="1.25">
      <path d="M99 52q5-1 7 3 2-5 8-5m-1-11q3 0 5 2 2-4 7-3M85 66q4 0 5 2 2-4 6-3"/>
    </g>
    <path fill="currentColor" opacity=".16" d="M0 154 69 132 111 102 132 108 162 91 177 96 222 73 248 81V164H0Z"/>
    <path fill="currentColor" opacity=".21" d="M0 150Q28 148 95 122T198 113L248 94V164H0Z"/>
    {kind===0?<><Turbine x={116} y={91} s={.48} a={23}/><Turbine x={225} y={82} s={.59} a={24}/><Turbine x={170} y={56} s={.94} a={-14}/></>:kind===1?<City/>:
     <><g stroke="currentColor" strokeWidth=".85" opacity=".9" fill="none">
        {[0,1,2].map(i=><path key={i} d={`M50 ${91+i*8} Q100 ${110+i*10} 122 ${85+i*10} Q150 ${89+i*9} ${178-4*i} ${44+17*i} Q213 ${77+18*i} 248 ${67+17*i}`}/>)}
     </g><Pylon x={192} y={21} s={.98}/><Pylon x={124} y={72} s={.58}/></>}
    <path fill="currentColor" opacity=".48" d="M0 151q50 0 103-22t90-7q25 6 55-7v49H0Z"/>
    <path fill={`url(#${id})`} d="M8 163Q79 113 149 135T248 108V164H8Z"/>
    <path fill="currentColor" opacity=".78" d="M53 164q66-18 100-12 66-37 95-16v28Z"/>
    <g stroke="white" fill="none" strokeWidth=".8" opacity=".55">
      {Array.from({length:7},(_,i)=><path key={i} d={`M${35+i*20} 170Q126 ${114+i*8} 198 ${148+i*4}L253 ${122+i*7}`}/>)}
    </g>
  </svg>
}
export function Contours() {
  return <svg className="contours" width="230" height="260" viewBox="0 0 230 260" aria-hidden="true">
    {Array.from({length:26},(_,i)=><path key={i} d={`M-10 ${75+i*6}C55 ${135+i*3} 67 ${2+i*9} 146 ${65+i*5}S217 ${53+i*7} 275 ${10+i*8}`} stroke="currentColor" strokeWidth=".75" fill="none"/>)}
  </svg>
}
