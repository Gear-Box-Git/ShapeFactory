const {chromium}=require('playwright');
exports.open=async(w=1600,h=900)=>{const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage({viewport:{width:w,height:h}});p.on('pageerror',e=>console.log('PAGEERR',e.message,e.stack?.split('\n')[1]));p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});
await p.goto('file://'+require('path').resolve(__dirname,'../../dist/index.html')+'');await p.waitForFunction(()=>window.shapeFactory);await p.evaluate(()=>{shapeFactory.manual=true;document.fonts.load('20px "Lilita One"')});await p.waitForTimeout(300);
const step=(secs)=>p.evaluate((s)=>{const g=shapeFactory;for(let t=0;t<s;t+=1/30)g.update(1/30,false);g.update(1/60)},secs);
const shot=async(n)=>{await p.evaluate(()=>shapeFactory.update(1/60));await p.screenshot({path:(process.env.SHOTS||'/tmp')+'/'+n+'.jpg',type:'jpeg',quality:80})};
return{b,p,step,shot}};
