'use strict';

module.exports = (sequelize, DataTypes) => sequelize.define('PerkCard', {
  perkId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
  cardId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true }
}, { tableName: 'card_perk_cards', timestamps: false, indexes: [{ fields: ['cardId'] }] });
