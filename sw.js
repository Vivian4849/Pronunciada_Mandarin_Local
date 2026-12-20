// Pronunciada 预加载缓存：大文件存本机，第二次打开秒开
// 语料 JSON / 页面 HTML 走网络优先，保证老师改的内容立刻生效
var CACHE = 'pronunciada-cache-v3';

self.addEventListener('install', function(e){
  self.skipWaiting();
});
self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        if(k !== CACHE) return caches.delete(k);
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function(e){
  var req = e.request;
  if(req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch(err){ return; }
  if(url.origin !== self.location.origin) return;

  var p = url.pathname.toLowerCase();
  var isDoc = (p.indexOf('.json') >= 0) || (p.indexOf('.html') >= 0) || (p === '/') || (p.slice(-1) === '/');
  if(isDoc){
    e.respondWith(networkFirst(req));
  } else {
    e.respondWith(cacheFirst(req));
  }
});

function cacheFirst(req){
  return caches.open(CACHE).then(function(cache){
    return cache.match(req).then(function(hit){
      if(hit) return hit;
      return fetch(req).then(function(resp){
        if(resp && resp.ok){ cache.put(req, resp.clone()).catch(function(){}); }
        return resp;
      });
    });
  });
}

function networkFirst(req){
  return fetch(req).then(function(resp){
    if(resp && resp.ok){
      var copy = resp.clone();
      caches.open(CACHE).then(function(cache){ cache.put(req, copy).catch(function(){}); });
    }
    return resp;
  }).catch(function(err){
    return caches.open(CACHE).then(function(cache){
      return cache.match(req).then(function(hit){
        if(hit) return hit;
        throw err;
      });
    });
  });
}
