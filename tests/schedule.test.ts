import {it,expect} from 'vitest';
import {parseSchedule,displayTime} from '../src/schedule.js';
const now=Date.parse('2026-11-30T12:00:00Z');
it('parses Moscow wall time independently of the server time zone',()=>{const v=parseSchedule('2026-12-01 10:30',now);expect(new Date(v).toISOString()).toBe('2026-12-01T07:30:00.000Z');expect(displayTime(v)).toContain('10:30');});
it.each(['2026-11-31 12:00','2026-12-01 25:00','завтра утром','2026-11-30 14:59','2026-12-20 10:00'])('rejects invalid or out-of-window date %s',value=>expect(()=>parseSchedule(value,now)).toThrow());
it('uses the Moscow calendar date for editorial research near UTC midnight',async()=>{
 const {todayInMoscow}=await import('../src/schedule.js');expect(todayInMoscow(new Date('2026-12-02T22:00:00Z'))).toBe('2026-12-03');
});
