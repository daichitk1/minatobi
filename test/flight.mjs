import assert from 'node:assert/strict';
import { makePose, PLANS, TIMES, WEATHER, pose, gaze, phase, clock, PARKED_ALT } from '../src/flight.js';
import { guideFor, speaking, mouthAt, roundingAt } from '../src/guide.js';
import lines from '../src/assets/guide.json' with {type:'json'};
import spokenText from '../scripts/lines.json' with {type:'json'};
import { keyframes } from './movie-steps.mjs';

const allCues=new Set();
assert.deepEqual(Object.keys(lines).sort(),Object.keys(spokenText).sort());
for (const [key,l] of Object.entries(lines)){
  assert.equal(l.text,spokenText[key].text);
  assert.ok(Math.abs(Buffer.from(l.mouth,'base64').length/30 - l.seconds)<.034);
  assert.equal(Buffer.from(l.mouth,'base64').length,Buffer.from(l.rounding,'base64').length);
  const bytes=Buffer.from(l.mp3,'base64');
  assert.ok(bytes.length>l.seconds*6000 && bytes.length<l.seconds*9800);
  assert.equal(bytes.toString('ascii',0,3),'ID3');
}

const hz = 30;
for (const p of Object.values(PLANS)) {
  const { T } = p;
  const anchors=[...keyframes(p,hz)];
  assert.ok(anchors[0]===0 && anchors.at(-1)===T.end*hz-1);
  for(let i=1;i<anchors.length;i++){
    const gap=anchors[i]-anchors[i-1];
    assert.ok(gap>=1 && gap<=6);
    if(anchors[i]<T.depart*hz || anchors[i]>T.touchdown*hz)assert.equal(gap,1);
  }
  const start = pose(0,makePose(),p);
  let cur=makePose(),prev=pose(0,makePose(),p);
  let speed=0,total=0,maxAccel=0,maxTurn=0,maxVertical=0,top=0;
  let [yaw,pitch]=gaze(0,p);
  const phases=new Set();
  for (let i=1;i<=T.end*hz;i++) {
    const t=i/hz;
    pose(t,cur,p);
    const s=cur.pos.distanceTo(prev.pos)*hz;
    const turn=cur.quat.angleTo(prev.quat)*hz*180/Math.PI;
    maxTurn=Math.max(turn,maxTurn);
    maxAccel=Math.max(maxAccel,Math.abs(s-speed)*hz);
    maxVertical=Math.max(maxVertical,Math.abs(cur.pos.y-prev.pos.y)*hz);
    top=Math.max(top,cur.alt);
    total+=Math.hypot(cur.pos.x-prev.pos.x,cur.pos.z-prev.pos.z);
    assert.ok(Number.isFinite(cur.alt) && cur.alt>=PARKED_ALT-1e-6);
    assert.equal(cur.onGround,t<=T.lift || t>=T.touchdown);
    assert.ok(cur.progress>=prev.progress && cur.progress<=1);
    const next=gaze(t,p);
    const degPerSecond=Math.hypot(yaw-next[0],pitch-next[1])*hz*180/Math.PI;
    assert.ok(degPerSecond<(t>=T.lift && t<T.touchdown ? 16 : 62));
    [yaw,pitch]=next;
    phases.add(phase(t,p));
    if (cur.onGround) {
      assert.ok(start.pos.distanceTo(cur.pos)<1e-6);
      assert.ok(start.quat.angleTo(cur.quat)<1e-6);
      assert.equal(cur.speed,0);
    }
    speed=s;
    [prev,cur]=[cur,prev];
  }
  assert.ok(maxAccel<5 && maxTurn<20 && maxVertical<10);
  assert.ok(Math.abs(total-p.length)<3);
  assert.ok(Math.abs(top-p.alt)<2);
  assert.ok(pose(T.end+1000,cur,p).pos.distanceTo(start.pos)<1e-6);
  assert.equal(prev.progress,1);
  assert.deepEqual([...phases],['搭乗','離陸準備','離陸','上昇','遊覧','降下','着陸進入','着陸','到着']);
  for (const [time,range] of Object.entries(TIMES)) {
    assert.equal(clock(0,p,time),range.from*60000);
    assert.equal(clock(T.end+1,p,time),range.to*60000);
    for (const weather of Object.keys(WEATHER)) {
      const guide=guideFor(p,time,weather);
      assert.equal(mouthAt(guide,0),0);
      assert.equal(roundingAt(guide,T.end),0);
      let last=0;
      for (const cue of guide) {
        allCues.add(cue.key);
        assert.ok(cue.start>last && cue.end>cue.start && cue.end<=T.end);
        assert.equal(speaking(guide,cue.start+.2),cue);
        assert.ok(cue.mouth.length>24 && cue.mouth.some(x=>x>95));
        assert.ok(Number.isFinite(mouthAt(guide,cue.start+.1)));
        assert.ok(cue.rounding.some(x=>x>55) && cue.rounding.some((x,i)=>x!==cue.mouth[i]));
        assert.ok(Number.isFinite(roundingAt(guide,cue.start+.1)));
        last=cue.end;
      }
      assert.equal(guide[0].key,time==='morning'?'morning':time==='night'?'evening':'day');
      assert.ok(guide.some(cue=>cue.key===p.id));
      if(weather!=='clear') assert.ok(guide.some(cue=>cue.key===weather));
      assert.ok(guide.at(-1).start>T.touchdown);
      assert.ok(guide.find(cue=>cue.key==='land').end<T.touchdown);
      assert.equal(speaking(guide,T.end),undefined);
    }
  }
  console.log(p.name,'距離',total.toFixed(0),'m / 速度の変化',maxAccel.toFixed(2),'m/s² / 最大昇降',maxVertical.toFixed(2),'m/s');
}
// 横浜の既存案内が抜けていないこと。全地域の和集合は areas.mjs で照合。
assert.deepEqual([...allCues].sort(),
  'bay bridge bridgeview city cloudy cross day dusk evening ferris headset home land lift morning night noon park parkview pier rain red skyline sunrise thanks tower turn window'.split(' '));
console.log('台詞',allCues.size,'種類。全プラン・時間帯・天気の組み合わせを確認');
