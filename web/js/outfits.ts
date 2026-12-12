import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeos } from './util.ts';

export const outfits = [
  {name:'西街背包客', color:'#229d97', description:'青绿夹克 · 橘色背包'},
  {name:'漓江船家', color:'#3b68a2', description:'靛蓝对襟衫 · 竹斗笠'},
  {name:'桂花茶客', color:'#d65854', description:'珊瑚盘扣衫 · 斜挎茶包'},
  {name:'遇龙骑手', color:'#f1ac2f', description:'姜黄骑行服 · 头盔护目镜'},
];

// 衣物按可动关节合并。左右肢体复用同一份几何，换装时保留骨架和动画进度。
const box = new THREE.BoxGeometry();
const soft = new RoundedBoxGeometry(1,1,1,1,.18);
const ball = new THREE.SphereGeometry(.5,12,8);
const band = new THREE.CylinderGeometry(.5,.5,1,20);
const cone = new THREE.CylinderGeometry(.055,.5,1,24);
export function buildOutfit(id:number) {
  const list: Parameters<typeof mergeGeos>[0] = [];
  function part(color:number|string, x:number, y:number, z:number, w:number, h:number, d:number,
    geo: THREE.BufferGeometry = box, tilt = 0) {
    const m = new THREE.Matrix4().makeRotationZ(tilt).scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    list.push({geo, m, c:new THREE.Color(color).toArray()});
  }
  function finish() {
    const geometry = mergeGeos(list);
    list.length = 0;
    return geometry;
  }
  const shirt = outfits[id].color;
  const pants = [0x344861,0x24324b,0x48576e,0x233046][id];
  const trim = [0xffbd45,0x98dfdd,0xffdfa2,0x283348][id];
  const skin = 0xf6b788, hair = 0x3a2931, ink = 0x221c2a, cream = 0xffefd0;

  part(shirt,0,.275,0,.476,.573,.30,soft);
  part(shirt,0,.466,0,.636,.129,.164,soft);
  part(pants,0,.004,0,.408,.17,.26,soft);
  part(skin,0,.607,0,.16,.14,.16,band);
  part(shirt,0,.55,0,.29,.087,.245,band);
  part(skin,0,.77,-.025,.395,.404,.38,ball);
  part(hair,0,.813,.045,.416,.41,.355,ball);
  part(hair,0,.932,-.046,.402,.18,.345,ball);
  for (const s of [-1,1]) {
    part(skin,s*.186,.77,-.017,.075,.095,.076,ball);
    part(hair,s*.166,.84,-.10,.05,.123,.08,ball);
    part(ink,s*.073,.783,-.196,.029,.045,.026,ball);
    part(0xf08876,s*.112,.736,-.169,.045,.023,.02,ball);
    part(ink,s*.014,.708,-.203,.037,.009,.009,box,s*.21);
  }

  if (id === 0) {
    part(trim,0,.959,0,.45,.246,.45,ball);
    part(0xe28c2d,0,.935,0,.456,.041,.456,band);
    part(trim,0,.915,-.187,.418,.045,.295,soft);
    part(0x225451,0,.932,.218,.157,.039,.026,soft);
    part(cream,-.039,.933,.232,.034,.043,.013);
    part(0xd57932,0,1.081,0,.055,.02,.055,band);
    part(0x17555f,0,.282,-.151,.026,.538,.01);
    part(trim,0,.466,-.162,.04,.06,.013);
    part(0xbe5327,0,.30,.202,.391,.477,.213,soft);
    part(0xf58a38,0,.434,.256,.405,.203,.157,soft);
    part(trim,0,.184,.307,.304,.166,.072,soft);
    // 旅行章、侧袋水壶和顶端的卷毯。
    part(0x205751,0,.416,.337,.155,.083,.014,soft);
    part(cream,-.02,.408,.347,.066,.045,.009,box,.785);
    part(cream,.024,.404,.347,.045,.038,.009,box,.785);
    part(trim,.036,.437,.347,.025,.025,.013,ball);
    part(0x43abac,.208,.262,.231,.091,.22,.091,band);
    part(0x1c5565,.208,.39,.231,.063,.036,.063,band);
    part(0xc96731,.208,.187,.231,.107,.132,.108,soft);
    const roll = band.clone().rotateZ(Math.PI/2);
    part(0x437878,0,.577,.231,.459,.132,.132,roll);
    for (const s of [-1,1]) {
      part(0x623727,s*.146,.577,.231,.04,.142,.142,roll);
      part(0x99cdc0,s*.23,.577,.231,.007,.084,.084,roll);
      part(0x305c5d,s*.233,.577,.231,.007,.043,.043,roll);
      part(0x6a392d,s*.141,.467,.337,.024,.159,.017);
      part(cream,s*.141,.408,.349,.04,.034,.014);
      part(0x6a392d,s*.151,.343,-.151,.052,.428,.025,soft,s*.081);
      part(0x6a392d,s*.135,.548,.016,.055,.035,.32);
      part(trim,s*.15,.34,-.17,.054,.032,.016);
    }
  } else if (id === 1) {
    part(0xeabe74,0,1.003,0,.805,.225,.805,cone);
    part(0x9e5d31,0,.895,0,.808,.023,.808,band);
    part(0xb3763d,0,1.061,0,.259,.018,.259,band);
    part(0xffda8f,0,.966,0,.57,.019,.57,band);
    part(trim,0,.294,-.151,.031,.536,.017);
    part(0x193762,0,.075,0,.48,.092,.306,soft);
    for (let i=0; i<4; i++) {
      part(cream,0,.176+i*.096,-.165,.111,.013,.014);
      part(trim,0,.176+i*.096,-.178,.034,.026,.022,ball);
    }
    for (const s of [-1,1]) {
      part(trim,s*.12,.37,.153,.315,.031,.014,box,-s*.68);
      part(cream,s*.12,.34,.155,.315,.011,.014,box,-s*.68);
      part(0x996439,s*.202,.734,-.044,.014,.341,.014,box,-s*.4);
    }
    part(0xc47637,.173,.111,.171,.16,.226,.137,soft);
    part(0xefd094,.173,.18,.18,.169,.035,.144);
  } else if (id === 2) {
    part(hair,0,1.026,.066,.263,.24,.258,ball);
    part(trim,0,.966,.062,.254,.028,.248,band);
    for (let i=0; i<5; i++) {
      const a = i*Math.PI*.4;
      part(cream,.147+.047*Math.sin(a),.94+.047*Math.cos(a),-.158,.061,.063,.04,ball);
    }
    part(0xffbb32,.147,.94,-.177,.055,.055,.039,ball);
    part(0xac3842,0,.089,0,.49,.057,.31,soft);
    part(trim,.084,.405,-.154,.016,.324,.012,box,.55);
    for (let i=0; i<3; i++) {
      part(trim,.037+i*.051,.485-i*.083,-.164,.094,.02,.014,soft);
    }
    part(0x62383a,-.039,.311,-.163,.035,.633,.021,box,-.65);
    part(0x62383a,-.039,.311,.155,.035,.633,.021,box,-.65);
    part(0x97512c,-.155,.103,-.188,.222,.195,.104,soft);
    part(0xe09954,-.155,.154,-.221,.228,.099,.064,soft);
    part(trim,-.155,.113,-.257,.05,.042,.014);
    for (const s of [-1,1]) {
      part(trim,s*.159,.191,.154,.045,.045,.012,box,.785);
      part(trim,s*.104,.166,.154,.025,.025,.012,box,.785);
    }
  } else {
    part(trim,0,.946,0,.475,.297,.464,ball);
    part(shirt,0,1.005,-.015,.415,.221,.448,ball);
    part(cream,0,.955,.221,.153,.048,.028,soft);
    part(trim,0,.803,-.182,.405,.105,.074,soft);
    part(cream,0,.321,0,.483,.097,.305,soft);
    part(trim,0,.259,0,.482,.035,.306,soft);
    part(trim,0,.041,0,.466,.081,.293,soft);
    for (const s of [-1,1]) {
      part(0x224567,s*.095,.804,-.219,.168,.079,.025,soft);
      part(0x8dd6e1,s*.095,.809,-.235,.029,.071,.009,box,-.48);
      part(trim,s*.082,1.076,-.045,.037,.047,.218,soft);
      part(trim,s*.075,.143,.155,.134,.115,.039,soft);
    }
  }
  const body = finish();
  const width = id===1 ? .201 : .159;
  part(shirt,0,-.132,0,width,.337,.20,soft);
  part(trim,0,-.265,0,width+.006,.035,.205,soft);
  const arm = finish();
  part(id===1 ? shirt : skin,0,-.135,0,.118,.285,.134,soft);
  if (id===1 || id===3) part(trim,0,-.218,0,.135,.075,.152,soft);
  part(id===3 ? trim : skin,0,-.295,0,.14,.162,.149,ball);
  const forearm = finish();
  part(pants,0,-.211,0,.182,.46,.202,soft);
  if (id===3) part(shirt,0,-.347,0,.186,.043,.207);
  const thigh = finish();
  part(id===3 ? skin : pants,0,-.207,0,.156,.452,.164,soft);
  part(id===3 ? cream : trim,0,-.36,0,.158,id===3 ? .16 : .034,.166,soft);
  const calf = finish();
  part(id===0 ? 0xa64b28 : pants,0,-.03,-.05,.176,.136,.305,soft);
  part(cream,0,-.095,-.05,.183,.04,.32,soft);
  part(trim,0,.005,-.15,.146,.034,.034);
  const shoe = finish();
  return {body, arm, forearm, thigh, calf, shoe};
}
