import { atlas } from './atlas.js';
import { photos } from './photos.js';

// 全国一覧を先に開いた場合、行き先が決まるまで都市のダウンロードも GPU 初期化もしない。
const entry=new URLSearchParams(location.search).get('city') ?? document.documentElement.dataset.entry;
if (entry==='all') {
  document.title='港灯｜全国のヘリ遊覧';
  document.body.classList.add('directory');
  document.getElementById('poster').style.backgroundImage='url("'+photos.tokyo+'")';
  atlas(null);
} else {
  import('./main.js');
}
