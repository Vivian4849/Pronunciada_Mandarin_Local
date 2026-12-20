/**
 * Pronunciada 发音评分 → Google Sheets 记录后端
 * ============================================================
 * 用法：
 *   1. 新建一个 Google Sheet（表格）
 *   2. 菜单「扩展程序 → Apps Script」，删掉默认内容，把本文件全部粘贴进去
 *   3. 把下面的 SHEET_NAME 改成你的工作表名（默认 "评分记录"）
 *   4. 保存，然后「部署 → 新建部署 → 类型：Web 应用」
 *      - 执行身份：我
 *      - 访问权限：任何人（这样学生无需 Google 账号也能提交）
 *   5. 复制部署生成的网址（形如 https://script.google.com/macros/s/AKfycb.../exec）
 *      填到前端 sheets-bridge.js 的 WEB_APP_URL
 *
 * 安全说明：
 *   - 音频不会上传，本脚本只接收分数文本。
 *   - 可设置 ACCESS_CODE 做简单校验（前端需一致）。留空则不校验。
 *   - Web App 地址相当于公开写入口，别外泄给无关人员。
 */

// ===== 可修改配置 =====
var SHEET_NAME = '评分记录';   // 工作表名，首次运行会自动建表头和列
var ACCESS_CODE = '';          // 可选访问码，例如 'myclass2026'；留空表示不校验

// 表头顺序 —— 与前端 sheets-bridge.js 里的 FIELDS 必须一致
var HEADERS = [
  'timestamp',            // 提交时间（ISO）
  'student_id',           // 学生编号（前端填写）
  'sentence_id',          // 句子编号（targets 里的序号）
  'reference_text',       // 参考文本（学生应读的句子）
  'attempt_number',       // 第几次尝试（同一学生同一句自动递增）
  'sentence_score',       // 句子总分 0-1
  'tone_score',           // 声调平均分 0-1
  'initial_score',        // 声母平均分 0-1
  'final_score',          // 韵母平均分 0-1
  'fluency',              // 流利度 0-1
  'completeness',         // 完整度 0-1
  'lowest_word',          // 最低分词
  'lowest_word_score',    // 最低分词分数 0-1
  'lowest_phone',         // 最低音素 IPA
  'lowest_phone_score',   // 最低音素分数 0-1
  'worst_tone_char',      // 声调错得最厉害的字
  'worst_tone_expected',  // 该字应读声调
  'worst_tone_heard',     // 该字实际听成声调
  'worst_tone_prob',      // 该字声调概率 0-1
  'ui_language',          // 学生界面语言
  'group_id',             // 语料组别（网址 ?g= 的值；默认组留空）
  'session_no',           // 练习轮次（网址 ?n= 的值，如 1=前测 2=后测）
  'tone_lenient',         // 是否开启声调宽容模式（1=开 0=关）
  'relaxed_chars',        // 本次被放宽判定的变调字
  'raw_result_json'       // 完整评分 JSON（可选，单元格可容纳）
];

/**
 * Web App 入口：接收前端 POST 的 JSON
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return respond(false, 'empty request');
    }
    var payload = JSON.parse(e.postData.contents);

    // 可选访问码校验
    if (ACCESS_CODE && payload.access_code !== ACCESS_CODE) {
      return respond(false, 'invalid access code');
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
    }
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS);
      sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }

    // 按表头顺序生成一行，缺失字段留空
    var row = HEADERS.map(function (h) {
      var v = payload[h];
      if (v === undefined || v === null) return '';
      if (typeof v === 'object') return JSON.stringify(v);
      return v;
    });
    sheet.appendRow(row);

    return respond(true, 'ok', sheet.getLastRow() - 1);
  } catch (err) {
    return respond(false, String(err));
  }
}

/** 浏览器直接打开 Web App 地址时的提示（也用于连通性自检） */
function doGet(e) {
  return ContentService.createTextOutput(
    'Pronunciada sheets bridge is alive. ' +
    'Sheet: ' + SHEET_NAME + '. ' +
    'Rows: ' + (SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME)
      ? SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME).getLastRow()
      : 0)
  ).setMimeType(ContentService.MimeType.TEXT);
}

/** 手动测试：在 Apps Script 编辑器里选中这个函数点「运行」 */
function testAppend() {
  var fake = {
    timestamp: new Date().toISOString(),
    student_id: 'TEST001',
    sentence_id: 0,
    reference_text: '你好，今天天气很好。',
    attempt_number: 1,
    sentence_score: 0.95,
    tone_score: 0.88,
    initial_score: 0.97,
    final_score: 0.99,
    ui_language: 'zh'
  };
  Logger.log(doPost({ postData: { contents: JSON.stringify(fake) } }));
}

function respond(ok, message, rowNum) {
  return ContentService.createTextOutput(
    JSON.stringify({ ok: ok, message: message, row: rowNum || null })
  ).setMimeType(ContentService.MimeType.JSON);
}
