import {isIP} from 'node:net';

export function helpRateIdentity(connection){
 const raw=connection?.clientIp;
 if(typeof raw!=='string')return 'unknown';
 const ip=raw.toLowerCase();
 const mapped=ip.startsWith('::ffff:')?ip.slice(7):'';
 if(isIP(mapped)===4)return mapped;
 return isIP(ip)?ip:'unknown';
}
