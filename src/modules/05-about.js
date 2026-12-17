// Shared download helper, update notes and the About dialog.
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();const t=setTimeout(()=>URL.revokeObjectURL(u),600000);try{if(t&&t.unref)t.unref()}catch(e){}}
const APP_UPDATE_NOTES=[
  '3.8.0 · 搜索结果高亮关键词/打开结果定位并高亮段落或经文',
  '3.7.0 · 导入自适应并发/边存包边整理/多核心解码/按内存调整缓存/解析失败可重新整理',
  '3.6.1 · 导入后台化与取消/大备份修复/断点续传/可隐藏进度',
  '3.6.0 · 后台导入/备份/恢复/断点续传/原始包按需读取/夜间模式可读性',
  '3.5.0 · 流式备份/独立备份密码/圣经首页菜单/紧凑阅读控件',
  '3.2.0 · 备份与恢复独立图标/关闭子面板回到原菜单',
  '3.1.0 · 高亮颜色更亮更柔和/记住上次颜色',
  '3.0.0 · 官方笔记导入导出/自动日夜主题',
  '2.9.0 · 设置弹窗统一/关于入口/使用说明分节/隐藏空加密提示',
  '2.8.0 · 应用锁数字键盘/返回来源/栏目界面精简',
  '2.7 · 分层缓存省内存/沉浸阅读/弹窗完整可见/原始包加密状态',
  '2.1.0 · 应用锁/恢复码/加密备份 · 挖掘宝石/检索手册精简导入/摘录按需解密',
  '2.0.1 · 安全加固/恢复顺序/构建检查/分享修复',
  '2.0 · 原始包分享/重新导入/备份 v2/搜索范围分组/source-first',
  '1.0 · 统一阅读器题头/栏目位置恢复/相关链接浮窗/笔记标记/每日经文分页',
  '0.14 · 界面一致性/统一图标与菜单/使用说明/无障碍',
  '0.13 · 圣经/出版物全文搜索/最近搜索/搜索结果返回',
  '0.12 · 圣经串珠/经文信息/单节复制/经文笔记',
  '0.11 · 可收起笔记编辑器/撤销重做/栏目位置恢复',
  '0.10 · 稳定分类 ID/自定义分类/分类管理',
  '0.9 · 界面与内容语言分离/语言版本切换/跨语言笔记',
  '0.8 · 个人研读/标签/高亮笔记/稳定 ID/流式备份恢复',
  '0.7 · 多语言界面/拼音/滑动翻页/聚会周切换',
  '0.6 · 五栏目导航/首页每日经文/圣经分步浏览',
  '0.5 · 拆分存储/解析容错/诊断与自动测试',
  '0.4 · 桌面三栏阅读/多种阅读样式/注释支持',
  '0.3 · 模块化源码/批量导入/阅读历史/备份'
];
async function showAbout(){
  try{
    const d=await buildDiagnostics();
    const storage=d.storage?`${fmtMb(d.storage.usage)} / ${fmtMb(d.storage.quota)}`:'—';
    const lines=[
      `${t('应用版本')}：${d.appVersion}`,
      `${t('数据库版本')}：${d.dbName} v${d.dbVersion}`,
      `${t('存储')}：${storage}`,
      `${t('出版物')}：${d.books.length} · ${t('笔记')}：${d.counts.notes} · ${t('划线')}：${d.counts.highlights??'—'}`,
      '',
      `${t('更新记录')}：`,
      ...APP_UPDATE_NOTES,
      '',
      t('离线应用不会联网检查更新；更新时请用新的单 HTML 文件替换，并先导出备份。')
    ];
    modalReturnToMenu=true;say(t('关于'),lines.join('\n'));
  }catch(e){modalReturnToMenu=true;say(t('关于'),e.message||String(e))}
}
