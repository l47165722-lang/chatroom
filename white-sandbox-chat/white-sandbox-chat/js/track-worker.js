// 모션 트래킹 추론 워커: 무거운 추론을 화면을 그리는 메인 스레드 밖에서 돌려요
import { TaskSet } from './track-core.js';

let set = null;
onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'want') {
      set ||= new TaskSet({ delegates: m.delegates, inWorker: true });
      await set.setWant(m.want);
      postMessage({ id: m.id });
    } else if (m.type === 'frame') {
      let res;
      try { res = set.detect(m.bmp, m.ts); } finally { m.bmp.close(); }
      postMessage({ id: m.id, res });
    }
  } catch (e) { postMessage({ id: m.id, error: String(e?.message || e) }); }
};
