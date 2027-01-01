'use strict';

const json = (field) => ({
  get() {
    const raw = this.getDataValue(field);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (_) { return null; }
  },
  set(v) { this.setDataValue(field, v ? JSON.stringify(v) : null); }
});

/**
 * CardPerk = 卡片權益（貴賓室、機場接送、限量登錄優惠…）。
 * 與「回饋活動」不同：不算回饋金額，管的是何時開放登錄、還剩幾次、有沒有達到消費門檻。
 * 一項權益可綁多張卡（例如同銀行兩張頂級卡共用次數）。
 */
module.exports = (sequelize, DataTypes) => {
  const CardPerk = sequelize.define('CardPerk', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    externalRef: { type: DataTypes.STRING(120), allowNull: true, comment: '內建目錄或外部匯入的識別碼，重複匯入時用來更新同一筆' },
    title: { type: DataTypes.STRING(160), allowNull: false },
    category: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'other' },
    provider: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'network', comment: 'network=發卡組織 / bank=發卡銀行' },
    detail: { type: DataTypes.TEXT, allowNull: true },
    threshold: { type: DataTypes.STRING(300), allowNull: true, comment: '使用條件（文字）' },
    quota: { type: DataTypes.STRING(120), allowNull: true, comment: '名額（文字），例如 300 次/月' },
    prep: { type: DataTypes.STRING(500), allowNull: true, comment: '開搶前要先備好的事' },
    openRule: { type: DataTypes.TEXT, allowNull: true, comment: '開放登錄時間 JSON，格式見 services/perkSchedule.js', ...json('openRule') },
    limits: { type: DataTypes.TEXT, allowNull: true, comment: '次數上限 JSON', ...json('limits') },
    spendRule: { type: DataTypes.TEXT, allowNull: true, comment: '累計消費門檻 JSON（任一達成即可）', ...json('spendRule') },
    useByRule: { type: DataTypes.STRING(20), allowNull: true, comment: 'month_end=搶到後當月底前要用完' },
    startDate: { type: DataTypes.DATEONLY, allowNull: true },
    endDate: { type: DataTypes.DATEONLY, allowNull: true },
    remind: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    remindMinutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 10 },
    lastRemindedFor: { type: DataTypes.DATE, allowNull: true, comment: '最近一次已推播提醒的開放時間，避免重複通知' },
    bookUrl: { type: DataTypes.STRING(1000), allowNull: true, comment: '登錄 / 預約網址' },
    sourceUrl: { type: DataTypes.STRING(1000), allowNull: true },
    sourceKind: { type: DataTypes.STRING(10), allowNull: true, comment: 'official=官網 / media=媒體，待官方確認' },
    verifiedAt: { type: DataTypes.DATEONLY, allowNull: true, comment: '內容查核日' },
    keywords: { type: DataTypes.TEXT, allowNull: true, comment: '商家關鍵字（換行分隔），「刷哪張」輸入相符商家時提示' },
    note: { type: DataTypes.STRING(500), allowNull: true },
    valuePerUse: { type: DataTypes.DECIMAL(10, 2), allowNull: true, comment: '每用一次約值多少元，用來計算一張卡值不值得留' }
  }, {
    tableName: 'card_perks',
    indexes: [
      { fields: ['userId'] },
      { unique: true, fields: ['userId', 'externalRef'], name: 'card_perks_user_ref_unique' }
    ]
  });
  return CardPerk;
};
