/**
 * Pronunciada 评分 → Google Sheets 前端桥接
 * ============================================================
 * 在 demo-zh.html 里，本脚本应在 pronunciada.js 之后、主逻辑之前引入：
 *   <script src="sheets-bridge.js"></script>
 *
 * 提供两个全局函数：
 *   SheetsBridge.configure({url, accessCode, enabled})  —— 由页面/老师设置
 *   SheetsBridge.submit(result, targetObj, meta)         —— 评分后调用
 *
 * 设计原则：
 *   - 只传分数文本，绝不上传音频。
 *   - 用 fetch(mode:'no-cors', content-type:text/plain) 提交，
 *     这是 Apps Script Web App 的标准免预检写法。
 *   - attempt_number 存在浏览器 localStorage，按 学生ID+句子 自动递增；
 *     同一台设备同一学生重复练同一句，会记 1、2、3 行独立记录。
 */

(function (global) {
  'use strict';

  var CONFIG = {
    url: '',            // 必填：Apps Script Web App URL（.../exec）
    accessCode: '',     // 可选：与 Code.gs 的 ACCESS_CODE 一致
    enabled: false      // 未配置 URL 时自动关闭，不影响纯评分演示
  };

  var FIELDS = [
    'timestamp', 'student_id', 'sentence_id', 'reference_text', 'attempt_number',
    'sentence_score', 'tone_score', 'initial_score', 'final_score', 'fluency', 'completeness',
    'lowest_word', 'lowest_word_score', 'lowest_phone', 'lowest_phone_score',
    'worst_tone_char', 'worst_tone_expected', 'worst_tone_heard', 'worst_tone_prob',
    'ui_language', 'group_id', 'session_no', 'tone_lenient', 'relaxed_chars', 'raw_result_json'
  ];

  function num(x) { return typeof x === 'number' ? +x.toFixed(4) : ''; }
  function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }

  // 读取/递增 attempt_number
  function nextAttempt(studentId, sentenceKey) {
    var k = 'pronunciada_attempt_' + encodeURIComponent(studentId + '|' + sentenceKey);
    var n = 1;
    try {
      n = parseInt(localStorage.getItem(k) || '0', 10) + 1;
      localStorage.setItem(k, String(n));
    } catch (e) {}
    return n;
  }

  // 从评分结果里抽取所有要写入 Sheets 的字段
  function buildPayload(result, targetObj, meta) {
    meta = meta || {};
    var syls = [], phones = [];
    (result.words || []).forEach(function (w) {
      (w.syllables || []).forEach(function (s) { syls.push(s); });
      (w.phones || []).forEach(function (p) {
        if (typeof p.prob === 'number') phones.push({ ipa: p.ipa, prob: p.prob, word: w.text });
      });
    });
    phones.sort(function (a, b) { return a.prob - b.prob; });
    var toneProbs = syls.map(function (s) { return s.tone_prob; })
      .filter(function (p) { return typeof p === 'number'; });

    // 声调错得最厉害的字：tone_expected 与 tone_heard 不一致且 prob 最低
    var toneWrong = syls.filter(function (s) {
      return s.tone_expected && s.tone_heard && s.tone_expected !== s.tone_heard;
    });
    toneWrong.sort(function (a, b) { return (a.tone_prob || 1) - (b.tone_prob || 1); });
    var worst = toneWrong[0];

    // 声母/韵母均分 + 逐音素明细（明细只进后台 raw_result_json，学生端不显示）
    var ini = [], fin = [], detailRows = [], tws = (targetObj && targetObj.words) || [];
    for (var wi = 0; wi < (result.words || []).length; wi++) {
      var rw = result.words[wi], tw = tws[wi];
      if (!tw) continue;
      var tp = [];
      (tw.syllables || []).forEach(function (s) {
        (s.phones || []).forEach(function (p) {
          tp.push({ ipa: p.ipa, nucleus: !!p.nucleus, ch: s.text || '' });
        });
      });
      var rp = rw.phones || [];
      for (var pi = 0; pi < Math.min(tp.length, rp.length); pi++) {
        if (tp[pi].ipa !== rp[pi].ipa) continue;
        if (typeof rp[pi].prob !== 'number') continue;
        (tp[pi].nucleus ? fin : ini).push(rp[pi].prob);
        detailRows.push({
          word: rw.text || '', char: tp[pi].ch, type: tp[pi].nucleus ? 'final' : 'initial',
          ipa: rp[pi].ipa, prob: +rp[pi].prob.toFixed(4)
        });
      }
    }

    var studentId = meta.student_id || 'anonymous';
    var sentenceKey = meta.sentence_id != null ? String(meta.sentence_id)
      : ((targetObj && targetObj.text) || 'unknown');
    var lowestWord = (result.words || []).filter(function (w) { return typeof w.prob === 'number'; })
      .sort(function (a, b) { return a.prob - b.prob; })[0];

    return {
      timestamp: (function(){ var d=new Date(), p=function(n){return String(n).padStart(2,'0');}; return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes())+':'+p(d.getSeconds()); })(),
      student_id: studentId,
      sentence_id: meta.sentence_id != null ? meta.sentence_id : '',
      reference_text: (targetObj && targetObj.text) || '',
      attempt_number: nextAttempt(studentId, sentenceKey),
      sentence_score: num(result.prob),
      tone_score: num(mean(toneProbs)),
      initial_score: num(mean(ini)),
      final_score: num(mean(fin)),
      fluency: num(result.scores && result.scores.fluency),
      completeness: num(result.completeness),
      lowest_word: lowestWord ? lowestWord.text : '',
      lowest_word_score: lowestWord ? num(lowestWord.prob) : '',
      lowest_phone: phones[0] ? phones[0].ipa : '',
      lowest_phone_score: phones[0] ? num(phones[0].prob) : '',
      worst_tone_char: worst ? (worst.text || '') : '',
      worst_tone_expected: worst ? worst.tone_expected : '',
      worst_tone_heard: worst ? worst.tone_heard : '',
      worst_tone_prob: worst ? num(worst.tone_prob) : '',
      ui_language: meta.ui_language || '',
      group_id: meta.group_id || '',
      session_no: meta.session_no || '',
      tone_lenient: meta.tone_lenient || 0,
      relaxed_chars: meta.relaxed_chars || '',
      // 完整明细打包进同一格：原始评分结果 + 目标标注 + 声母/韵母逐项明细
      raw_result_json: JSON.stringify({ result: result, target: targetObj || null, breakdown: detailRows }),
      access_code: CONFIG.accessCode
    };
  }

  // 提交。返回 Promise<{ok, message}>；未启用时直接返回 {ok:false, message:'disabled'}
  function submit(result, targetObj, meta) {
    if (!CONFIG.enabled || !CONFIG.url) {
      return Promise.resolve({ ok: false, message: 'disabled' });
    }
    var payload = buildPayload(result, targetObj, meta);
    // Apps Script Web App 正确写法（Tanaike 方案）：string body，不设自定义 header，
    // 让浏览器用默认 text/plain 简单请求 → 跟随 302 后能读到 {ok:true} 回执。
    // 旧写法 no-cors + 自定义 header 会触发预检/CORS，误报 Failed to fetch（数据其实已写入）。
    return fetch(CONFIG.url, {
      method: 'POST',
      body: JSON.stringify(payload)
    }).then(function (resp) {
      return resp.text().then(function (txt) {
        try {
          var j = JSON.parse(txt);
          return { ok: !!j.ok, message: j.message || '', confirmed: true };
        } catch (e) {
          return { ok: resp.ok, message: 'http ' + resp.status, confirmed: resp.ok };
        }
      });
    }).catch(function (e) {
      return { ok: false, message: String(e), confirmed: false };
    });
  }

  global.SheetsBridge = {
    configure: function (opts) {
      opts = opts || {};
      if (opts.url != null) CONFIG.url = opts.url;
      if (opts.accessCode != null) CONFIG.accessCode = opts.accessCode;
      if (opts.enabled != null) CONFIG.enabled = opts.enabled;
      if (CONFIG.url && opts.enabled == null) CONFIG.enabled = true;
    },
    submit: submit,
    buildPayload: buildPayload,   // 暴露出来便于本地验证
    FIELDS: FIELDS
  };
})(window);
