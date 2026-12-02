'use client';
import {useEffect,useRef,useState} from 'react';
import {useClerk} from '@clerk/nextjs';
import styles from './account-menu.module.css';
import {privacyExport} from '@/lib/privacy-controls-copy';
/** Keep Clerk account/session actions inside a clearly dismissible native modal. */
/** #1538: exportEnabled (HARIMU_ACCOUNT_EXPORT_ENABLED via /api/citizen flags) adds one "Export my data" download link. */
export function AccountMenu({exportEnabled=false}:{exportEnabled?:boolean}={}){
  const clerk=useClerk();
  const menu=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const close=()=>{dialog.current?.close();setOpen(false);trigger.current?.focus();};
  useEffect(()=>{
    const element=dialog.current;
    if(!element)return;
    if(open&&!element.open)element.showModal();
    if(!open&&element.open)element.close();
  },[open]);
  useEffect(()=>{
    const element=menu.current;
    if(!open||!element)return;
    clerk.mountUserButton(element,{defaultOpen:true,__experimental_asStandalone:opened=>{if(!opened){dialog.current?.close();setOpen(false);trigger.current?.focus();}},appearance:{elements:{userButtonPopoverCard:styles.menu,userButtonPopoverFooter:styles.footer,userPreviewTextContainer:styles.previewText,userPreviewMainIdentifier:styles.previewIdentifier,userPreviewSecondaryIdentifier:styles.previewIdentifier}}});
    const user=clerk.user;
    const label=`${user?.fullName?.trim()||user?.username||user?.primaryEmailAddress?.emailAddress||'Account'} avatar`;
    const fixAlt=()=>labelAvatars(element,label);
    const observer=typeof MutationObserver==='undefined'?null:new MutationObserver(fixAlt);
    observer?.observe(element,{childList:true,subtree:true,attributes:true,attributeFilter:['alt','src']});
    fixAlt();
    return ()=>{observer?.disconnect();clerk.unmountUserButton(element);};
  },[clerk,open]);
  return <><button ref={trigger} className={styles.trigger} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls="harimu-account-menu" onClick={()=>setOpen(true)}>Account</button><dialog id="harimu-account-menu" ref={dialog} className={styles.dialog} aria-labelledby="harimu-account-title" onKeyDown={event=>{if(event.key==='Escape')event.stopPropagation();}} onCancel={event=>{event.preventDefault();close();}} onClose={()=>setOpen(false)} onClick={event=>{if(event.target===event.currentTarget)close();}}><div className={styles.content}><header><h2 id="harimu-account-title">Account menu</h2><button type="button" onClick={close} aria-label="Close account menu">Close</button></header>{exportEnabled&&<p className={styles.export}><a href="/api/account/export" download>{privacyExport.label}</a><span>{privacyExport.help.text}</span></p>}<div ref={menu} /></div></dialog></>;
}
/** Only Clerk's avatar images get the account label; other images (including decorative alt="") are left alone. */
export function labelAvatars(root:Pick<Element,"querySelectorAll">,label:string){
  root.querySelectorAll?.<HTMLImageElement>('img.cl-userButtonAvatarImage,img.cl-avatarImage').forEach(img=>{const alt=img.getAttribute('alt')?.trim()??'';if(!alt||/^'s\b/.test(alt))img.setAttribute('alt',label);});
}
