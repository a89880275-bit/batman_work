import {BlockList,isIP} from 'node:net';
import {AppError} from './errors.mjs';
export function normalizeIp(value){if(typeof value!=='string')return '';return value.startsWith('::ffff:')&&isIP(value.slice(7))===4?value.slice(7):value;}
export function networkList(value=''){
 const list=new BlockList();
 for(const entry of String(value).split(',').map(x=>x.trim()).filter(Boolean)){
  const [raw,prefix,...extra]=entry.split('/'),ip=normalizeIp(raw),family=isIP(ip);
  if(!family||extra.length||(prefix!==undefined&&(!/^\d+$/.test(prefix)||Number(prefix)>(family===4?32:128))))throw new Error('HELP_ALLOWED_NETWORKS 형식을 확인해 주세요.');
  if(prefix===undefined)list.addAddress(ip,family===4?'ipv4':'ipv6');else list.addSubnet(ip,Number(prefix),family===4?'ipv4':'ipv6');
 }
 return list;
}
export function requireHospital(config,connection){
 const ip=normalizeIp(connection?.clientIp),family=isIP(ip);
 if(!config.helpEnabled||!family||!networkList(config.helpAllowedNetworks).check(ip,family===4?'ipv4':'ipv6'))throw new AppError(403,'HELP_NETWORK_REQUIRED','병원 내부의 허용된 접속에서만 신청할 수 있습니다.');
 return ip;
}
