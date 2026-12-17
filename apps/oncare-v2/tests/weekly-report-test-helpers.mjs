export function worksheetFrom(base64) {
  const bytes=Buffer.from(base64,'base64');
  let offset=0;
  while(bytes.readUInt32LE(offset)===0x04034b50){
    const nameLength=bytes.readUInt16LE(offset+26),bodyLength=bytes.readUInt32LE(offset+18);
    const name=bytes.toString('utf8',offset+30,offset+30+nameLength);
    const start=offset+30+nameLength+bytes.readUInt16LE(offset+28);
    if(name==='xl/worksheets/sheet1.xml')return bytes.toString('utf8',start,start+bodyLength);
    offset=start+bodyLength;
  }
  throw new Error('Worksheet missing');
}
