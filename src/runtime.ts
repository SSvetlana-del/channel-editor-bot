import {config} from './config.js';
import {Store} from './store.js';
import {Telegram} from './telegram.js';
import {Queue} from './queue.js';
import {Researcher} from './research.js';
import {Editor} from './editor.js';
import {TopicRouter} from './topic-router.js';
import {Bot} from './bot.js';
export function runtime(){const store=new Store(),queue=new Queue(),telegram=new Telegram(config().TELEGRAM_BOT_TOKEN);return {store,queue,telegram,bot:new Bot(store,telegram,queue,new Editor(new Researcher()),new TopicRouter())};}
