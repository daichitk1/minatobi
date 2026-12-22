import {
  BufferGeometry, Color, CatmullRomCurve3, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  Mesh, MeshStandardMaterial, PointLight, RingGeometry, SphereGeometry, TubeGeometry, Vector3, MathUtils,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import faceData from './assets/captain.glb';
import { createFringe } from './fringe.js';
import { noise } from './flight.js';

const { smoothstep: ss } = MathUtils;
const v = p => new Vector3(...p);
const soft = (color, roughness = .78, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness, side: DoubleSide });
const mesh = (parent, shape, mat, p) => {
  const m = new Mesh(shape, mat);
  m.position.set(...p); m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
};
const oval = (parent, mat, p, r) => {
  const m = mesh(parent, new SphereGeometry(1, 24, 16), mat, p);
  m.scale.set(...r);
  return m;
};
const box = (parent, mat, p, dims, radius = .002) =>
  mesh(parent, new RoundedBoxGeometry(...dims, 2, radius), mat, p);
const wire = (parent, mat, points, radius) => {
  const curve = new CatmullRomCurve3(points.map(v));
  return mesh(parent, new TubeGeometry(curve, Math.max(7, points.length * 3), radius, 8), mat, [0, 0, 0]);
};

// 曲がる袖やパンツに沿わせた楕円断面。各断面で縫い目の方向と生地のゆとりを保つ。
function cloth(parent, mat, sections, axis = [1, 0, 0], crease = .015) {
  const positions = [], faces = [], n = 28;
  const centers = sections.map(s => v(s.slice(0, 3)));
  const dir = v(axis);
  for (let i = 0; i < sections.length; ++i) {
    const tangent = centers[Math.min(i + 1, centers.length - 1)].clone().sub(centers[Math.max(0, i - 1)]).normalize();
    const b = new Vector3().crossVectors(tangent, dir).normalize();
    dir.crossVectors(b, tangent).normalize();
    for (let j = 0; j < n; ++j) {
      const a = 2 * Math.PI * j / n;
      const wrinkle = 1 + crease * (Math.cos(a * 7 + i * .45) + .6 * Math.sin(4 * a - i * .7));
      const p = centers[i].clone().addScaledVector(dir, sections[i][3] * Math.cos(a) * wrinkle)
        .addScaledVector(b, sections[i][4] * Math.sin(a) * wrinkle);
      positions.push(...p.toArray());
      if (i) {
        const k = i * n + j, l = i * n + (j + 1) % n;
        faces.push(k - n, l - n, k, k, l - n, l);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setIndex(faces); g.computeVertexNormals();
  return mesh(parent, g, mat, [0, 0, 0]);
}
function lapel(parent, mat, points) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points.flat(), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
  return mesh(parent, g, mat, [0, 0, 0]);
}

export function createCaptain(root) {
  const pilot = new Group(), head = new Group(), model = new Group();
  pilot.position.set(.37, 0, .12); root.add(pilot);
  head.position.set(0, 1.269, -.056); pilot.add(head);
  head.rotation.order = 'YXZ';
  model.rotation.y = Math.PI; head.add(model);
  model.add(createFringe());
  // 窓の光が角膜に小さく映る。まぶたの奥に置き、瞬きに合わせて光を落とす。
  const reflection = soft(0xf5f2ee);
  reflection.emissive.setRGB(.55, .53, .49);
  for (const side of [-1, 1]) {
    oval(model, reflection, [side * .031 + .0018, .0455, .0942], [.00086, .00082, .00045]);
  }
  const face = [];
  const ready = new GLTFLoader().parseAsync(faceData.buffer, '').then(gltf => {
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = true;
      if (o.morphTargetInfluences) face.push(o);
      if (o.name === 'brows') {
        o.material.alphaTest = .18;
        o.material.transparent = true;
        o.material.opacity = .98;
        o.material.color.setRGB(.18, .15, .16);
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; ++i) {
          const inner = 1 - ss(Math.abs(pos.getX(i)), .012, .037);
          pos.setY(i, pos.getY(i) + .0035 * inner + .23 * (pos.getY(i) - .052));
        }
        o.position.y += .003;
      }
      if (o.name === 'eyes') {
        o.material.alphaTest = .5;
        o.material.roughness = .21;
        // 虹彩だけを濃い焦げ茶に。白目と角膜の反射を残す。
        const uv = o.geometry.attributes.uv;
        const tint = new Float32BufferAttribute(new Float32Array(uv.count * 3), 3);
        for (let i = 0; i < uv.count; i++) {
          const x = uv.getX(i), y = uv.getY(i);
          const r = Math.min(Math.hypot(x - .29, y - .71), Math.hypot(x - .705, y - .30));
          const iris = 1 - ss(r, .105, .133);
          tint.setXYZ(i, 1 - .84 * iris, 1 - .45 * iris, 1 - .25 * iris);
        }
        o.geometry.setAttribute('color', tint);
        o.material.vertexColors = true;
      }
      if (o.name === 'teeth') {
        // 上の前歯を唇のすぐ内側にそろえ、下の歯は口内の影に収める。
        o.position.set(0, -.0057, -.001);
        const pos = o.geometry.attributes.position;
        const jaw = o.geometry.morphAttributes.position[o.morphTargetDictionary.speak];
        const shade = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
        for (let i = 0; i < pos.count; i++) {
          const k = (.18 + .82 * ss(jaw.getY(i), -.012, -.002)) * (1 - .63 * ss(Math.abs(pos.getX(i)), .01, .022));
          shade.setXYZ(i, k, k, k);
        }
        o.geometry.setAttribute('color', shade);
        o.material.vertexColors = true;
        o.material.color.setRGB(.69, .66, .62);
      }
      if (o.name === 'face') {
        const attr = o.geometry.getAttribute('position');
        const lips = new Float32BufferAttribute(new Float32Array(attr.count * 3), 3);
        const targets = o.geometry.morphAttributes.position;
        const smile = targets[o.morphTargetDictionary.smile];
        const blink = targets[o.morphTargetDictionary.blink];
        const shadow = new Float32BufferAttribute(new Float32Array(attr.count * 3), 3);
        for (let i = 0; i < attr.count; i++) {
          const x = attr.getX(i), y = attr.getY(i), z = attr.getZ(i);
          // 首の付け根を襟の内側まで細くし、首を振っても肩に飛び出さないようにする。
          const w = 1 - ss(y, -.099, -.061);
          const cheek = (1 - ss(Math.abs(y - .002), .005, .055)) * ss(z, .008, .06) * ss(Math.abs(x), .016, .037);
          const nose = (1 - ss(Math.abs(x), .005, .025)) * (1 - ss(Math.abs(y - .006), .006, .036)) * ss(z, .08, .107);
          const lid = (1 - ss(Math.abs(Math.abs(x) - .031), .006, .017)) * (1 - ss(Math.abs(y - .044), .004, .012)) * ss(z, .07, .09);
          const chin = (1 - ss(y, -.075, -.044)) * ss(z, .018, .066);
          attr.setXYZ(i, x * (1 - .37*w + .038*cheek + .06*chin),
            y - .035*w + .005*chin + .18*(y-.044)*lid, z*(1-.49*w) + .0015*cheek - .005*nose);
          blink.setY(i, blink.getY(i) * (1 + .18*lid));
          // 「お」「う」などで口角を中心に寄せ、唇の先だけ前方に出す。
          const u = Math.hypot(x / .038, (y + .033) / .022);
          const k = (1 - ss(u, .36, 1.07)) * ss(z, .075, .096);
          lips.setXYZ(i, -.27 * x * k, -.08 * (y + .033) * k, .004 * k);
          const socket = Math.hypot((Math.abs(x)-.031)/.029, (y-.044)/.018);
          // 微笑むときは口角に合わせて頬も少し持ち上げる。
          const corner = Math.hypot((Math.abs(x)-.024)/.023, (y+.033)/.022);
          const lift = (1 - ss(corner, .1, 1)) * ss(z, .056, .08);
          smile.setY(i, smile.getY(i) + .0019 * lift + .002 * cheek);
          const ao = 1 - .11 * (1 - ss(socket,.2,1)) * ss(z,.055,.086)
            - .36 * ss(y,.064,.104) - .23 * (1-ss(y,-.102,-.068));
          const blush = (1 - ss(Math.hypot((Math.abs(x)-.043)/.028, (y-.015)/.023), .2, 1)) * ss(z, .04, .082);
          shadow.setXYZ(i, ao * (1 + .1*blush), ao * (1 - .14*blush), ao * (1 - .08*blush));
        }
        attr.needsUpdate = true;
        o.geometry.computeVertexNormals();
        o.geometry.setAttribute('color',shadow);
        o.material.vertexColors = true;
        // updateMorphTargets は属性名から辞書を作り直すため、GLB 側の表情名を引き継ぐ。
        for (const [name, index] of Object.entries(o.morphTargetDictionary)) targets[index].name = name;
        lips.name = 'round';
        o.geometry.morphAttributes.position.push(lips);
        o.updateMorphTargets();
        o.material.color.setRGB(1, .96, .93);
        o.material.emissiveMap = o.material.map;
        o.material.emissive = new Color(.013, .006, .003);
      }
    });
    model.add(gltf.scene);
  });
  const white = soft(0xe6ebef), collar = soft(0xfbfcfc), clothBlue = soft(0x17283b), tie = soft(0x15263b);
  const leather = soft(0x201e20, .55), gold = soft(0xe9b95f, .42, .42), fabric = soft(0x343941);
  const headset = soft(0x293137, .42, .18), steel = soft(0x92989d, .32, .62), foam = soft(0x101318);
  oval(head, soft(0x311619), [0, -.042, -.064], [.026, .016, .008]);
  // 上体を少し乗客側に向ける。腕は肘から先を操縦桿に残す。
  const upper = new Group(), sleeves = [], turn = .23;
  pilot.add(upper);
  cloth(upper, white, [
    [0, .687, .036, .143, .107], [0, .748, .028, .157, .112], [0, .767, .026, .164, .115],
    [0, .79, .018, .154, .108], [0, .873, .005, .163, .114], [0, .947, -.009, .183, .12],
    [0, 1.016, -.024, .198, .124], [0, 1.065, -.03, .223, .108], [0, 1.097, -.033, .206, .099],
    [0, 1.141, -.045, .109, .084], [0, 1.152, -.05, .071, .068],
  ]);
  const neckband = mesh(upper, new CylinderGeometry(.063, .076, .059, 32, 1, true), collar, [0, 1.1415, -.056]);
  neckband.scale.z = 1.14;
  const rim = mesh(upper, new RingGeometry(.55, 1, 32), soft(0xc8cdd1), [0, 1.171, -.056]);
  rim.rotation.x = -Math.PI/2;
  rim.scale.set(.063,.063*1.14,1);
  for (const s of [-1, 1]) {
    lapel(upper, collar, [[.006*s,1.138,-.143],[.054*s,1.168,-.095],[.099*s,1.135,-.093],[.054*s,1.045,-.152]]);
  }
  lapel(upper, tie, [[-.017,1.102,-.15],[.017,1.102,-.15],[.039,.981,-.159],[-.039,.981,-.159]]);
  lapel(upper, tie, [[-.039,.981,-.159],[.039,.981,-.159],[.038,.787,-.101],[-.038,.787,-.101]]);
  box(upper, tie, [0,1.103,-.15],[.041,.04,.023],.009).rotation.z = Math.PI/4;
  box(upper, gold, [0,.952,-.157],[.077,.006,.008]);
  box(upper, white, [-.105,.96,-.123],[.083,.093,.012]).rotation.y = .25;
  box(upper, gold, [-.105,1.012,-.137],[.071,.009,.004]).rotation.y = .25;
  box(pilot, clothBlue, [0,.713,.019],[.315,.112,.23],.042);
  for (const s of [-1, 1]) {
    // 肩章・肩のハーネスと腰ベルト
    const ep = new Group(); ep.position.set(s*.156,1.128,-.042); ep.rotation.z = -s*.314; upper.add(ep);
    box(ep, clothBlue,[0,0,0],[.121,.014,.062],.006);
    for (let i=0;i<4;i++) box(ep,gold,[s*(.044-i*.014),.008,0],[.008,.0025,.057],.0008);
    oval(ep,gold,[-s*.043,.009,0],[.006,.003,.006]);
    cloth(upper,fabric,[[s*.16,1.075,.236,.025,.006],[s*.163,1.084,.158,.026,.006],
      [s*.147,1.096,.074,.027,.006],[s*.11,1.139,.02,.026,.005],
      [s*.094,1.146,-.037,.026,.005],[s*.097,1.135,-.084,.027,.005],
      [s*.107,1.098,-.117,.026,.005],[s*.098,1.028,-.14,.025,.006],
      [s*.074,.927,-.153,.024,.007],[s*.053,.82,-.111,.024,.007],[s*.024,.741,-.103,.024,.007]]);
    box(upper,steel,[s*.074,.913,-.156],[.055,.035,.01]).rotation.z = -s*.2;
    box(upper,fabric,[s*.074,.913,-.163],[.045,.019,.008]).rotation.z = -s*.2;
    wire(pilot,fabric,[[s*.19,.674,.119],[s*.2,.71,-.009],[s*.15,.75,-.086],[s*.015,.739,-.119]],.021);
    cloth(pilot,clothBlue,[[s*.097,.717,.18,.102,.088],[s*.092,.727,.004,.097,.088],
      [s*.1,.72,-.18,.087,.078],[s*.117,.706,-.34,.079,.075],[s*.122,.686,-.406,.076,.075],
      [s*.123,.646,-.454,.074,.068],[s*.123,.54,-.511,.069,.063],[s*.127,.43,-.57,.057,.052],
      [s*.126,.371,-.604,.065,.055],[s*.126,.342,-.614,.062,.058]],[1,0,0],.035);
    box(pilot, leather,[s*.128,.335,-.678],[.118,.09,.255],.043).rotation.y=-s*.09;
  }
  oval(pilot, steel,[0,.743,-.126],[.032,.032,.012]);
  oval(pilot, foam,[0,.743,-.135],[.025,.025,.008]);

  // 右手はサイクリック、左手は集合ピッチ。両手を握りの角度に合わせる。

  for (const side of [-1,1]) {
    const left = side < 0;
    const wrist = left ? [-.256,.697,-.418] : [.043,.85,-.570];
    const hand = left ? [-.258,.694,-.494] : [.006,.855,-.64];
    const elbow = left ? [-.235,.832,-.078] : [.219,.834,-.259];
    const a=v(elbow), b=v(wrist);
    const section = (k, r) => [...a.clone().lerp(b,k).toArray(),r,r*.94];
    const shoulder = [side*.192,1.04,-.031];
    const s = v(shoulder);
    const up = (k,r) => [...s.clone().lerp(a,k).toArray(),r,r*1.08];
    const sleeve = cloth(pilot,white,[up(-.24,.018),up(-.15,.053),up(0,.068),up(.32,.064),up(.70,.057),
      up(.79,.061),up(.86,.054),up(.98,.057),section(.05,.053),section(.14,.055),
      section(.23,.052),section(.30,.056),section(.39,.05),section(.74,.042),section(.83,.045),section(.95,.037)]);
    const pos = sleeve.geometry.attributes.position, turned = pos.clone();
    const vertex = new Vector3(), vertical = new Vector3(0, 1, 0);
    for (let i = 0; i < pos.count; ++i) {
      vertex.fromBufferAttribute(pos, i);
      vertex.applyAxisAngle(vertical, turn * ss(vertex.y, .87, 1.035));
      turned.setXYZ(i, vertex.x, vertex.y, vertex.z);
    }
    sleeve.geometry.morphAttributes.position = [turned];
    sleeve.updateMorphTargets();
    sleeves.push(sleeve);
    cloth(pilot,collar,[section(.84,.044),section(1,.039)]);
    if(left) {
      cloth(pilot,leather,[section(.91,.045),section(.981,.043)]);
      oval(pilot,steel,[-.28,.74,-.399],[.023,.01,.024]);
      oval(pilot,foam,[-.28,.746,-.399],[.019,.007,.019]);
    }
    const glove = new Group();glove.position.set(...hand);pilot.add(glove);
    if(left) glove.rotation.z = -1.18;
    oval(glove,leather,[side*.024,.002,.034],[.031,.048,.059]);
    for (let j=0;j<4;j++) {
      const h=.035-j*.021;
      wire(glove,leather,[[side*.034,h,.027],[side*.031,h,-.014],[side*.008,h,-.029],[-side*.016,h,-.02],[-side*.018,h,.001]],.0101);
    }
    wire(glove,leather,[[side*.005,.018,.056],[-side*.022,.034,.027],[-side*.028,.044,.007],[-side*.014,.049,-.009]],.014);
  }
  wire(pilot,foam,[[-.247,.36,.052],[-.247,.54,.049],[-.25,.66,-.325],[-.258,.69,-.54]],.019);
  wire(pilot,leather,[[-.257,.683,-.411],[-.258,.697,-.554]],.027);
  // ヘッドセット。頭の向きに合わせてマイクとケーブル端が動く。
  for(const s of [-1,1]){
    oval(head,foam,[s*.088,.013,-.002],[.022,.06,.046]);
    box(head,headset,[s*.109,.014,-.003],[.036,.098,.078],.017);
    oval(head,headset,[s*.126,.013,-.003],[.012,.039,.033]);
    oval(head,steel,[s*.136,.014,-.003],[.002,.017,.017]);
    oval(head,foam,[s*.138,.014,-.003],[.002,.013,.013]);
    for(const d of [-1,1]) wire(head,steel,[[s*.13,.035,d*.025],[s*.12,.071,d*.02],[s*.098,.093,d*.011]],.0031);
  }
  const arch=Array.from({length:21},(_,i)=>[.104*Math.cos(Math.PI*i/20),.062+.116*Math.sin(Math.PI*i/20),0]);
  wire(head,leather,arch,.011);
  wire(head,foam,[[-.099,-.014,-.020],[-.121,-.021,-.055],[-.097,-.038,-.111],[-.044,-.046,-.131]],.0045);
  oval(head,foam,[-.032,-.045,-.133],[.027,.012,.013]);
  // コードの上端をイヤーカップ、下端を座席のコネクタに固定。
  const cord=new CatmullRomCurve3([[-.11,1.25,-.065],[-.13,1.19,-.04],
    [-.205,1.158,.06],[-.255,.996,.13],[-.212,.847,.219]].map(v));
  const lead=mesh(pilot,new TubeGeometry(cord,21,.003,6),foam,[0,0,0]);
  const attr=lead.geometry.attributes.position, center=new Vector3();
  const axis=new Vector3(), offset=new Vector3(), tip=new Vector3();
  function moveLead(){
    cord.points[0].set(-.115,-.023,.024).applyQuaternion(head.quaternion).add(head.position);
    cord.points[1].set(-.136,-.092,.043).applyQuaternion(head.quaternion).add(head.position);
    for(let i=0;i<=21;i++){
      const u=i/21;
      cord.getPoint(u,center);cord.getTangent(u,axis);
      const side=offset.set(0,1,.8).cross(axis).normalize();
      for(let j=0;j<=6;j++){
        const a=j*Math.PI/3, p=tip.copy(side).applyAxisAngle(axis,a).multiplyScalar(.0027).add(center);
        attr.setXYZ(i*7+j,p.x,p.y,p.z);
      }
    }
    attr.needsUpdate=true;
    lead.geometry.computeVertexNormals();
  }

  const turnToGuest = (time, touchdown) => ss(time, 1.7, 3.8) * (1 - ss(time, 7, 9.3))
    + ss(time, touchdown + .3, touchdown + 2.6);
  const key = new PointLight(0xffe5c6, .03, 1.22, 1.7);
  key.position.set(-.31,1.425,-.376);pilot.add(key);
  function animate(t, T, mouth, invE, night, rounding = 0) {
    const faceGuest = turnToGuest(t, T.touchdown);
    const torso = turnToGuest(t - .25, T.touchdown);
    upper.rotation.y = turn * torso;
    for (const sleeve of sleeves) sleeve.morphTargetInfluences[0] = torso;
    head.position.x = -.056 * Math.sin(upper.rotation.y);
    head.position.z = -.056 * Math.cos(upper.rotation.y);
    const scan=.14*noise(t*.65,30) + .17*ss(t,T.lift+2,T.depart);
    const nod = Math.exp(-(((t-6.18)/.23)**2)) + Math.exp(-(((t-T.end+1.58)/.29)**2));
    head.rotation.y=(1.36+.024*noise(t*1.6,3))*faceGuest + scan*(1-faceGuest);
    head.rotation.x=(.11-.16*ss(t,3.4,6))*faceGuest+.036*noise(t*1.27,7) - .10*ss(t,9.7,11)*(1-ss(t,12.4,14)) - .097*nod;
    head.rotation.z=.018*noise(t,2) - .052*faceGuest;
    moveLead();
    const cycle = (t + .24 * Math.sin(.89 * t)) % 4.22;
    const blink = ss(cycle, 2.21, 2.29) * (1 - ss(cycle, 2.31, 2.46));
    reflection.emissiveIntensity = invE * .56 * (1 - blink);
    for (const m of face) {
      const weights = m.morphTargetInfluences, targets = m.morphTargetDictionary;
      weights[targets.blink] = blink;
      weights[targets.speak] = mouth * (.48 - .09 * rounding);
      weights[targets.smile] = faceGuest * (.93 + .19 * nod - .27 * rounding);
      if (m.name === 'face') {
        weights[targets.round] = rounding;
        m.material.emissiveIntensity = invE * 3.1;
      }
    }
    pilot.position.y=.0023*noise(t*1.2,1) +.00045*Math.sin(t*124);
    key.intensity=invE*(.28+.15*night);
  }
  return {pilot, head, ready, animate};
}
