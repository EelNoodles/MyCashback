'use strict';

module.exports = (sequelize, DataTypes) => {
  const User = sequelize.define('User', {
    id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
    firebaseUid: {
      type: DataTypes.STRING(128),
      allowNull: false,
      unique: true
    },
    email: { type: DataTypes.STRING(255), allowNull: true },
    displayName: { type: DataTypes.STRING(255), allowNull: true },
    calendarToken: { type: DataTypes.STRING(64), allowNull: true, comment: '權益行事曆訂閱網址的隨機代碼（唯讀）' }
  }, {
    tableName: 'users',
    indexes: [{ unique: true, fields: ['firebaseUid'] }]
  });

  return User;
};
