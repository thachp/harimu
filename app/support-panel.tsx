'use client';
/** #1591: "Need support?" button and its panel (native modal dialog, the account menu's pattern). Renders nothing while NEXT_PUBLIC_HARIMU_SUPPORT_PANEL is
 *  off. Static: no fetch, storage, cookie, beacon, analytics or counting. Wording from the #538 copy module as is; the AI distress lines stay unwired. */
import {useEffect,useRef,useState} from 'react';
import styles from './account-menu.module.css';
import {supportLink,supportPanel} from '../lib/support-resources-copy';
import {resourceParts,supportPanelEnabled,supportResource} from '../lib/support-panel';

export function SupportPanel(){return supportPanelEnabled()?<Panel/>:null;}
function Panel(){
 const [open,setOpen]=useState(false);
 const trigger=useRef<HTMLButtonElement>(null),dialog=useRef<HTMLDialogElement>(null);
 const close=()=>{dialog.current?.close();setOpen(false);trigger.current?.focus();};
 useEffect(()=>{const element=dialog.current;if(!element)return;if(open&&!element.open)element.showModal();if(!open&&element.open)element.close();},[open]);
 const [before,after]=resourceParts(supportPanel.resource.text);
 return <><button ref={trigger} className={styles.trigger} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls="harimu-support-panel" aria-label={supportLink.accessibleName} onClick={()=>setOpen(true)}>{supportLink.label}</button>
  <dialog id="harimu-support-panel" ref={dialog} className={styles.dialog} aria-labelledby="harimu-support-title" onKeyDown={event=>{if(event.key==='Escape')event.stopPropagation();}} onCancel={event=>{event.preventDefault();close();}} onClose={()=>setOpen(false)} onClick={event=>{if(event.target===event.currentTarget)close();}}>
   <div className={styles.content}><header><h2 id="harimu-support-title">{supportPanel.title}</h2><button type="button" onClick={close}>{supportPanel.dismiss}</button></header>
    <p>{supportPanel.notTherapy.text}</p><p>{supportPanel.pointer.text}</p>
    <p>{before}<a href={supportResource.href} target="_blank" rel="noopener noreferrer">{supportResource.text}</a>{after}</p></div>
  </dialog></>;
}
