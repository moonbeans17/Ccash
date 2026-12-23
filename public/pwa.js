if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js',{type:'module'}).then(()=>navigator.serviceWorker.ready).then(registration=>{
    if(document.querySelector('#content'))registration.active?.postMessage('cache-shell');
  }).catch(error=>console.warn('CCash app setup:',error.message));
}
