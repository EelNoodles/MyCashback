'use strict';

/**
 * PaymentMethod = 支付方式（icash Pay, LINE Pay, 街口、悠遊付…）
 */
module.exports = (sequelize, DataTypes) => {
  const PaymentMethod = sequelize.define('PaymentMethod', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    name: { type: DataTypes.STRING(120), allowNull: false },
    imageUrl: {
      type: DataTypes.STRING(500),
      allowNull: true,
      comment: '使用者上傳的支付方式圖片路徑'
    },
    color: { type: DataTypes.STRING(20), allowNull: true },
    aliases: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: '別名清單（換行或逗號分隔），供外部記帳系統回報名稱比對'
    },
    note: { type: DataTypes.STRING(500), allowNull: true },
    archivedAt: { type: DataTypes.DATE, allowNull: true, comment: '停用時間；停用後不再出現在選單、清單與建議，但紀錄保留' }
  }, {
    tableName: 'payment_methods',
    indexes: [
      { fields: ['userId'] },
      { unique: true, fields: ['userId', 'name'], name: 'payment_methods_user_name_unique' }
    ]
  });

  return PaymentMethod;
};
