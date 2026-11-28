import { chromium } from 'playwright';
import fs from 'node:fs';
const L = fs.readFileSync(new URL('../cache/layout.json', import.meta.url), 'utf8');
const html = `<canvas id=c width=1920 height=1080></canvas><script>
const L=${L};const c=document.getElementById('c').getContext('2d');c.fillStyle='#0b0b0f';c.fillRect(0,0,1920,1080);
const pal=['#A238FF','#F673FF','#FF3D3D','#FF673D','#FCFF60','#96F9F3','#3448FC','#D09AFF','#FFBB95','#C7FBF8','#AAB2FF','#FBBBFF','#FF9999','#2F7C90','#90931E','#C01FC3','#DB452C','#6E14BD','#BFBFBF','#FDFF95','#2836B5'];
const X=x=>960+x*0.9,Y=y=>540+y*0.9;
c.globalAlpha=0.06;c.strokeStyle='#fff';for(const [a,b] of L.links){c.beginPath();c.moveTo(X(L.nodes[a].x),Y(L.nodes[a].y));c.lineTo(X(L.nodes[b].x),Y(L.nodes[b].y));c.stroke();}
c.globalAlpha=1;for(const n of L.nodes){c.fillStyle=pal[n.g];c.beginPath();c.arc(X(n.x),Y(n.y),n.seed?3:1.8,0,7);c.fill();}
c.font='bold 22px sans-serif';c.fillStyle='#fff';c.textAlign='center';for(const t of L.continents)c.fillText(t.name,X(t.x),Y(t.y));
c.font='13px sans-serif';c.fillStyle='#ccc';for(const t of L.districts)c.fillText(t.name,X(t.x),Y(t.y)+18);
</script>`;
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.setContent(html); await p.screenshot({ path: process.argv[2] }); await b.close();
