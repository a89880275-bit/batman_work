// Binary requests use the same help/manager cookie namespace as JSON requests.
export function fetchDownload(path){
 const url=new URL(path,location.origin);
 if(url.origin!==location.origin||!url.pathname.startsWith('/api/v1/'))throw Error('다운로드 경로를 확인해 주세요.');
 const surface=location.pathname.includes('/help')?'help':location.pathname.includes('/manager')?'manager':null;
 return fetch(url,{credentials:'same-origin',headers:surface?{'x-oncare-surface':surface}:{}});
}
export async function downloadFile(path,name){
 const response=await fetchDownload(path);
 if(!response.ok){let message='다운로드하지 못했습니다.';try{message=(await response.json()).error?.message||message;}catch{}throw Error(message);}
 saveDownload(await response.blob(),name);
}

export function saveDownload(blob,name){
 const href=URL.createObjectURL(blob),anchor=document.createElement('a');
 anchor.href=href;anchor.download=name;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);
}
