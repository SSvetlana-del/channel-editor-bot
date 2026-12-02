import type {VercelRequest,VercelResponse} from '@vercel/node';
import {config} from '../src/config.js';
import {ConfigurationError} from '../src/errors.js';
export default function handler(_req:VercelRequest,res:VercelResponse){
 let fields:string[]=[],problems:Record<string,string>={};
 try{config();}catch(e){fields=e instanceof ConfigurationError?e.fields:['configuration'];if(e instanceof ConfigurationError)problems=e.problems;}
 // Names are already public in .env.example; never return environment values.
 return res.status(fields.length?503:200).json({ok:fields.length===0,service:'product-draft-editor',release:'1.2.2-research-and-photo-replacement',configuration:{valid:fields.length===0,invalidFields:fields,problems}});
}
