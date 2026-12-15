import driver from './rules.js'
import {run} from './runtime.js'
import {pack,unpack} from './containers.js'

function handle(input){
  if(input.state)unpack(input.state)
  const result=run(driver,input,true)
  if(result.state)pack(result.state)
  return result
}

if(globalThis.nanInput.op==='stream')globalThis.nanFrame=handle
else process.stdout.write(JSON.stringify(handle(globalThis.nanInput)))
