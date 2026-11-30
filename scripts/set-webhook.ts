import {config} from '../src/config.js';
import {Telegram} from '../src/telegram.js';
const c=config();
new Telegram(c.TELEGRAM_BOT_TOKEN).configure(c.APP_URL,c.TELEGRAM_WEBHOOK_SECRET).then(username=>console.log('Webhook registered for @'+username)).catch(()=>{console.error('Setup failed. Check environment variables. No credentials were printed.');process.exitCode=1;});
