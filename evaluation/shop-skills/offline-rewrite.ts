import { request } from "node:http";
import { lstatSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";

function localSocket() {
  const path=process.env.SHOP_LOCAL_REPAIR_SOCKET;
  if (!path || !isAbsolute(path)) return;
  try {
    const parent=lstatSync(dirname(path)), file=lstatSync(path);
    if (file.isSocket() && parent.isDirectory() && !(parent.mode & 0o077)
        && parent.uid===process.getuid?.() && file.uid===parent.uid) return path;
  } catch { return; }
}



export async function askOffline(system:string,input:string,maxTokens=700,schema?:object):Promise<string> {
  const socketPath=localSocket();
  if (!socketPath) throw new Error("本地文字模型未启动，可保留原稿或手动修改");
  const body=JSON.stringify({model:"shop-local",seed:221,temperature:0,max_tokens:maxTokens,stream:false,
    chat_template_kwargs:{enable_thinking:false},...(schema ? {json_schema:schema} : {response_format:{type:"json_object"}}),
    messages:[{role:"system",content:system},{role:"user",content:input}]});
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(new Error("本地模型未完成，原稿未变。请检查服务或缩短稿件。"));
    const call=request({socketPath,path:"/v1/chat/completions",method:"POST",
      headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(body)}},res=>{
      let raw="";
      res.setEncoding("utf8");
      res.on("data",chunk=>{ raw+=chunk; if (raw.length>150000) res.destroy(new Error("response size")); });
      res.on("error",fail);
      res.on("end",()=>{
        try {
          const result=JSON.parse(raw);
          const choice=result.choices?.[0];
          if (res.statusCode!==200 || result.model!=="shop-local" || choice?.finish_reason!=="stop" ||
              typeof choice.message?.content!=="string") return fail();
          resolve(choice.message.content);
        } catch { fail(); }
      });
    });
    call.on("error",fail);
    call.setTimeout(90000,()=>call.destroy(new Error("timeout")));
    call.end(body);
  });
}
