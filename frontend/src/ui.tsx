import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronDown, X, type LucideIcon } from 'lucide-react'

export function Switch({items,value,onChange,label}:{items:string[]; value:number; onChange:(i:number)=>void;label:string}) {
  return <div className="switch" role="group" aria-label={label}>{items.map((text,i)=>
    <button key={text} aria-pressed={i===value} onClick={()=>onChange(i)}>{text}</button>)}</div>
}

export function Picker({label,items,value,onChange,icon:Icon}:{label:string;items:(string|[string,string])[];value:string;onChange:(v:string)=>void;icon?:LucideIcon}){
  return <label className="picker">{Icon&&<Icon size={16}/>}<select value={value} aria-label={label} onChange={e=>onChange(e.target.value)}>
    {items.map(item=>{const [id,name]=typeof item==='string'?[item,item]:item;return <option value={id} key={id}>{name}</option>})}
    </select><ChevronDown size={15}/></label>
}

export function Modal({title,icon:Icon,onClose,children,wide=false,locked=false}:{title:string;icon:LucideIcon;onClose:()=>void;children:ReactNode;wide?:boolean;locked?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog ref={ref} aria-labelledby="modal-title" className={wide?'wide':''}
      onClick={e=>{if(e.target===e.currentTarget&&!locked){
        const {left,right,top,bottom}=e.currentTarget.getBoundingClientRect()
        if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom)onClose()
      }}}
      onCancel={e=>{e.preventDefault();if(!locked)onClose()}}>
    <div className="modal-head"><h2 id="modal-title"><Icon size={20}/>{title}</h2>
      <button className="icon-btn" disabled={locked} aria-label="关闭" onClick={onClose}><X size={20}/></button>
    </div>{children}
  </dialog>
}
