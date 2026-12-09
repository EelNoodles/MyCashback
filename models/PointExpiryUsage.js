'use strict';

/**
 * PointExpiryUsage — 到期提醒的使用歷程
 * 一筆到期點數不一定一次用完：例如 128 點到期，先用掉 80（剩 48），之後再用 48。
 * 每次使用記一筆；PointExpiry.usedAmount 為所有使用的加總（快取）。
 *
 * historyId：使用時若選擇「同時從餘額扣除」，會建立一筆 PointHistory(spend)
 * 並記在這裡；刪除這筆使用會連帶刪除該紀錄，刪除該紀錄也會刪除這筆使用。
 */
module.exports = (sequelize, DataTypes) => {
  const PointExpiryUsage = sequelize.define('PointExpiryUsage', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    expiryId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    pointId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: {
      type: DataTypes.DECIMAL(18, 2),
      allowNull: false,
      comment: '這次使用了多少點'
    },
    usedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
      comment: '使用時間'
    },
    historyId: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
      comment: '連動扣除餘額時建立的 PointHistory(spend) ID；null 代表沒有扣除餘額'
    },
    note: { type: DataTypes.STRING(500), allowNull: true }
  }, {
    tableName: 'point_expiry_usages',
    indexes: [
      { fields: ['expiryId'] },
      { fields: ['pointId'] },
      { fields: ['historyId'] }
    ]
  });

  return PointExpiryUsage;
};
