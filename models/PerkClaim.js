'use strict';

/**
 * PerkClaim = 某次開放的結果或一次使用紀錄。
 * claimed（搶到、還沒用）與 used（已使用）會佔用次數；missed（沒搶到）與 skipped（這次不搶）不佔。
 */
module.exports = (sequelize, DataTypes) => sequelize.define('PerkClaim', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  perkId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  status: { type: DataTypes.ENUM('claimed', 'used', 'missed', 'skipped'), allowNull: false, defaultValue: 'claimed' },
  openAt: { type: DataTypes.DATE, allowNull: true, comment: '對應哪一次開放；手動記錄使用時為空' },
  quantity: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
  claimedAt: { type: DataTypes.DATE, allowNull: false, comment: '計算每月 / 每年次數時以此日期為準' },
  usedAt: { type: DataTypes.DATE, allowNull: true },
  useBy: { type: DataTypes.DATEONLY, allowNull: true, comment: '使用期限' },
  note: { type: DataTypes.STRING(300), allowNull: true }
}, {
  tableName: 'card_perk_claims',
  indexes: [{ fields: ['userId'] }, { fields: ['perkId'] }]
});
