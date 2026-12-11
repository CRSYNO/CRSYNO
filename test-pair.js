// Quick WS test: A creates, B joins, C is rejected, messages relay, leaving notifies the peer.
const WebSocket = require('ws');
const open = () => new Promise(r => { const w = new WebSocket('ws://localhost:3000'); w.q = []; w.on('message', d => w.q.push(JSON.parse(d))); w.on('open', () => r(w)); });
const wait = async (w, t) => { for (let i = 0; i < 50; i++) { const m = w.q.find(x => x.t === t); if (m) return m; await new Promise(r => setTimeout(r, 40)); } throw new Error('timeout ' + t); };
(async () => {
  const a = await open(), b = await open(), c = await open();
  a.send(JSON.stringify({ t: 'pair_create', name: 'A' })); const { code } = await wait(a, 'pair_created');
  b.send(JSON.stringify({ t: 'pair_join', code, name: 'B' }));
  console.log('A sees', (await wait(a, 'paired')).peer, '| B sees', (await wait(b, 'paired')).peer);
  c.send(JSON.stringify({ t: 'pair_join', code })); console.log('third device:', (await wait(c, 'error')).msg);
  a.send(JSON.stringify({ t: 'pair_msg', data: { k: 'text', text: 'hi' } })); console.log('B got:', (await wait(b, 'pair_msg')).data.text);
  a.close(); await wait(b, 'peer_left'); console.log('B notified when A left'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
