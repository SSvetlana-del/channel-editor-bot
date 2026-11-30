import type {VercelRequest,VercelResponse} from '@vercel/node';
export default function handler(_req:VercelRequest,res:VercelResponse){return res.status(200).json({ok:true,service:'product-draft-editor',release:'1.0.0'});}
