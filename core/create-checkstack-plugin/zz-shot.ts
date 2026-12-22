import { chromium } from "@playwright/test";
const [url,out,...rest]=process.argv.slice(2);
const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1400,height:900}});
const errs:string[]=[]; let n=0,nav=0; p.on("pageerror",e=>errs.push(e.message)); p.on("console",m=>{if(m.type()==="error")errs.push("C:"+m.text().slice(0,300))}); p.on("request",()=>n++);p.on("response",r=>{if(r.status()>=400)errs.push(r.status()+" "+r.url())});p.on("requestfailed",r=>errs.push("RF "+r.url()));p.on("framenavigated",f=>{if(f===p.mainFrame())nav++});
const t=Date.now(); await p.goto(url!,{waitUntil:"commit"});
await p.waitForTimeout(700); await p.screenshot({path:out+"-early.png"});
if(rest[0]) { await p.getByText(rest[0]).first().waitFor({timeout:40000}).catch(()=>errs.push("TIMEOUT")); }
console.log("ms",Date.now()-t,"reqs",n,"nav",nav);
await p.waitForTimeout(2500); await p.screenshot({path:out+".png"});
console.log([...new Set(errs)].slice(0,12).join("\n")); await b.close();
