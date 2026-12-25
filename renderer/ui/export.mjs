import { getState } from '../core/store.mjs';
import { buildChartPng } from '../charts/export.mjs';

export function mountExport({ showToast } = {}) {
  const btn = document.getElementById('exportBtn');
  if (!btn) return;

  btn.title = 'Сохранить PNG (с событиями и A/B)';

  btn.addEventListener('click', async () => {
    const state = getState();
    if (state.N === 0) {
      showToast?.('Сначала загрузите лог!');
      return;
    }

    const oldTitle = btn.title;
    btn.disabled = true;
    btn.style.opacity = '0.5';

    try {
      const holder = document.getElementById('canvasHolder');
      const sourceWidth = holder ? holder.getBoundingClientRect().width : undefined;

      const { bytes, filename } = await buildChartPng(state, {
        sourceWidth: sourceWidth && sourceWidth > 0 ? sourceWidth : undefined,
      });

      if (window.electronAPI?.isElectron && window.electronAPI.savePng) {
        const res = await window.electronAPI.savePng(bytes, filename);
        if (res?.canceled) return;
        if (res?.error) {
          showToast?.('Ошибка сохранения: ' + res.error);
          return;
        }
        showToast?.('PNG сохранён: ' + res.path);
      } else {
        const blob = new Blob([bytes], { type: 'image/png' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast?.('PNG сохранён');
      }
    } catch (e) {
      console.error('[export]', e);
      showToast?.('Ошибка экспорта: ' + e.message);
    } finally {
      btn.disabled = false;
      btn.style.opacity = '';
      btn.title = oldTitle;
    }
  });
}
