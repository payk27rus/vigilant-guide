// Единый источник правды для имён IPC-каналов.
// Импортируется и в main.js, и в preload.js — рассинхрон имён исключён.

module.exports = {
  // renderer → main (invoke/handle)
  PICK_FILE: 'pick-file',
  READ_FILE: 'read-file',
  SAVE_PNG: 'save-png',

  // main → renderer (send/on)
  TRIGGER_OPEN: 'trigger-open', // сигнал из меню «Файл → Открыть…»
  OPEN_FILE: 'open-file'        // резерв: если main шлёт payload сам
};
