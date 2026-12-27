import { atlas } from './atlas.js';
import { photos, light } from './photos.js';
import { current, flightLink } from './destinations.js';

// 全国一覧を先に開いた場合、行き先が決まるまで都市のダウンロードも GPU 初期化もしない。
const params=new URLSearchParams(location.search);
const entry=params.get('city') ?? document.documentElement.dataset.entry;
if (entry==='all') {
  document.title='港灯｜全国のヘリ遊覧';
  document.body.classList.add('directory');
  document.getElementById('poster').style.backgroundImage='url("'+photos.tokyo+'")';
  atlas(null);
  document.getElementById('title').removeAttribute('aria-busy');
} else {
  // 3Dエンジンの取得中も街の一覧へは移動できる。
  document.getElementById('choose').href=flightLink({key:'all'});
  document.querySelector('h1').textContent=current.name+'ヘリ遊覧';
  document.getElementById('summary').textContent=current.title+'を準備中';
  if (photos[current.key] && (!params.has('time') || params.get('time')===light[current.key])) {
    document.getElementById('poster').style.backgroundImage='url("'+photos[current.key]+'")';
  }
  import('./main.js').catch(error=>{
    const $=id=>document.getElementById(id);
    if (!$('fail').hidden) return;
    $('fail').hidden=false;
    $('failMsg').textContent='遊覧の準備中にエラーが発生しました。';
    $('failDetail').textContent='回線を確認し、もう一度お試しください。';
    $('reload').onclick=()=>location.reload();
    $('changeCity').onclick=()=>{
      const u=new URL(location.href);
      u.searchParams.set('city','all');
      location.assign(u);
    };
    console.error(error);
  });
}
