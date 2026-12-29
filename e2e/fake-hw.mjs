// Stand-ins for the physical devices, speaking the real wire formats over TCP: a dual-antenna receiver (NMEA + UBX, accepting RTCM),
// an ELM327 OBD adapter, and a base receiver sending RTCM-like bytes. Prints the ports as JSON on the first line.
import { createServer } from 'node:net';
import { appendFileSync } from 'node:fs';
import { encodeGga, encodeRmc } from '../edge/dist/nmea.js';
import { encodeRelPosNed } from '../edge/dist/ubx.js';

const [, , rtcmLog] = process.argv;
const listen = (onConn) => new Promise((res) => { const s = createServer(onConn); s.listen(0, '127.0.0.1', () => res(s.address().port)); });

const gnss = await listen((c) => {
  const t = setInterval(() => {
    c.write(encodeGga(9.0054, 38.7636, 4) + '\r\n');
    c.write(encodeRmc(Date.now(), 0) + '\r\n');
    c.write(encodeRelPosNed({ headingDeg: 63, headingAccDeg: 0.3, lengthM: 1.0 }));
  }, 100);
  c.on('data', (d) => appendFileSync(rtcmLog, d)); // corrections arriving from the yard base
  c.on('close', () => clearInterval(t)); c.on('error', () => clearInterval(t));
});
const obd = await listen((c) => {
  c.on('data', (d) => {
    for (const cmd of d.toString().split('\r').map((x) => x.trim()).filter(Boolean)) {
      const r = cmd === '010D' ? '41 0D 00' : cmd === '010C' ? '41 0C 0C 80' : 'OK';
      c.write(`${r}\r\r>`);
    }
  });
  c.on('error', () => {});
});
const base = await listen((c) => {
  const t = setInterval(() => c.write(Buffer.from([0xd3, 0x00, 0x04, 1, 2, 3, 4, 9, 9, 9])), 200);
  c.on('close', () => clearInterval(t)); c.on('error', () => clearInterval(t));
});
console.log(JSON.stringify({ gnss, obd, base }));
setInterval(() => {}, 1 << 30);
