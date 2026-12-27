// 画角と台詞の端が正しいか、時間のかかるブラウザ収録の前に検査する。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

if(process.argv[2]){
  globalThis.location={search:'?city='+process.argv[2]};
  const {PLANS}=await import('../src/flight.js');
  const {guideFor}=await import('../src/guide.js');
  const {current}=await import('../src/destinations.js');
  assert.equal(current.key,process.argv[2]);
  const from=Number(process.argv[4]),to=Number(process.argv[5]);
  assert.ok(from>=0 && to<=PLANS.city.T.end && from<to);
  const cues=guideFor(PLANS.city,process.argv[3],'clear').filter(c=>from<c.end&&to>c.start);
  assert.equal(cues.length,1);
  assert.ok(cues.every(c=>from<=c.start&&to>=c.end),process.argv[2]);
} else {
  const {MAX_ZOOM}=await import('../src/config.js');
  for(const mode of ['0','1']) {
    process.env.MOVIE_BUILDINGS=mode;
    const {flights}=await import('./japan-film.mjs?mode='+mode);
    let frames=0;
    for(const [city,time,from,to,,zoom=0] of flights) {
      assert.ok(Number.isInteger(from*24) && Number.isInteger(to*24));
      assert.ok(mode==='1' ? zoom>0 && zoom<=MAX_ZOOM : zoom===0);
      frames+=(to-from)*24;
      const check=spawnSync(process.execPath,[process.argv[1],city,time,String(from),String(to)],{stdio:'inherit'});
      assert.equal(check.status,0,city);
    }
    assert.equal(frames,45*24);
  }
  console.log('全国便の全景版・拡大版で各1,080フレーム、機長の案内が途中で切れないことを確認');
}
