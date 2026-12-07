import type {IncomingMessage,ServerResponse} from 'node:http';

// The handlers only need Node's HTTP contract and Vercel's response helpers.
// Keep these types local instead of installing the entire Vercel build SDK.
export interface VercelRequest extends IncomingMessage {body?:unknown}
export interface VercelResponse extends ServerResponse {
 status(code:number):VercelResponse;
 json(body:unknown):VercelResponse;
}
