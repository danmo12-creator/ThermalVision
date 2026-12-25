import { phantom } from './phantom.mjs';
import { solve } from './inverse.mjs';
import { openSession, parseCSV, validate, checkPitch } from './io.mjs';
self.onmessage = async ({ data: request }) => {
  try {
    let { data, p, truth, simulation, file, pitch } = request;
    validate(p);
    checkPitch(pitch);
    if (file) {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) ({ data, p, truth } = openSession(text));
      else {
        data = parseCSV(text, pitch);
        truth = null;
      }
    } else if (simulation) {
      truth = simulation.targets;
      data = phantom(simulation, (v) => postMessage({ progress: v * 0.8 }));
    } else data.pitch = pitch;
    postMessage({ progress: 0.82 });
    const result = solve(data, p);
    postMessage({ data, p, truth, result });
  } catch (e) {
    postMessage({ error: e.message || '计算失败，请核对数据格式' });
  }
};
