'use strict';

const sequelize = require('../config/database');
const { Sequelize, DataTypes } = require('sequelize');

const User = require('./User')(sequelize, DataTypes);
const Point = require('./Point')(sequelize, DataTypes);
const PointHistory = require('./PointHistory')(sequelize, DataTypes);
const CashbackEvent = require('./CashbackEvent')(sequelize, DataTypes);
const Card = require('./Card')(sequelize, DataTypes);
const PaymentMethod = require('./PaymentMethod')(sequelize, DataTypes);
const EventCard = require('./EventCard')(sequelize, DataTypes);
const EventPaymentMethod = require('./EventPaymentMethod')(sequelize, DataTypes);
const PointExpiry = require('./PointExpiry')(sequelize, DataTypes);
const PointExpiryUsage = require('./PointExpiryUsage')(sequelize, DataTypes);
const FcmToken = require('./FcmToken')(sequelize, DataTypes);
const AiApiKey = require('./AiApiKey')(sequelize, DataTypes);
const CardTransaction = require('./CardTransaction')(sequelize, DataTypes);
const CardTransactionApiKey = require('./CardTransactionApiKey')(sequelize, DataTypes);
const RewardReceipt = require('./RewardReceipt')(sequelize, DataTypes);
const CardPerk = require('./CardPerk')(sequelize, DataTypes);
const PerkCard = require('./PerkCard')(sequelize, DataTypes);
const PerkClaim = require('./PerkClaim')(sequelize, DataTypes);

// ---------- Associations ----------

// User 1 -> N Point / CashbackEvent / Card / PaymentMethod
User.hasMany(Point, { foreignKey: 'userId', onDelete: 'CASCADE' });
Point.belongsTo(User, { foreignKey: 'userId' });

User.hasMany(CashbackEvent, { foreignKey: 'userId', onDelete: 'CASCADE' });
CashbackEvent.belongsTo(User, { foreignKey: 'userId' });

User.hasMany(Card, { foreignKey: 'userId', onDelete: 'CASCADE' });
Card.belongsTo(User, { foreignKey: 'userId' });

User.hasMany(PaymentMethod, { foreignKey: 'userId', onDelete: 'CASCADE' });
PaymentMethod.belongsTo(User, { foreignKey: 'userId' });

// Point 1 -> N PointHistory
Point.hasMany(PointHistory, { foreignKey: 'pointId', as: 'histories', onDelete: 'CASCADE' });
PointHistory.belongsTo(Point, { foreignKey: 'pointId', as: 'point' });

// Point 1 -> N PointExpiry
Point.hasMany(PointExpiry, { foreignKey: 'pointId', as: 'expiries', onDelete: 'CASCADE' });
PointExpiry.belongsTo(Point, { foreignKey: 'pointId', as: 'point' });

// PointExpiry 1 -> N PointExpiryUsage (partial uses of an expiring batch)
PointExpiry.hasMany(PointExpiryUsage, { foreignKey: 'expiryId', as: 'usages', onDelete: 'CASCADE' });
PointExpiryUsage.belongsTo(PointExpiry, { foreignKey: 'expiryId', as: 'expiry' });

// User 1 -> N PointExpiry
User.hasMany(PointExpiry, { foreignKey: 'userId', onDelete: 'CASCADE' });
PointExpiry.belongsTo(User, { foreignKey: 'userId' });

// User 1 -> N FcmToken
User.hasMany(FcmToken, { foreignKey: 'userId', onDelete: 'CASCADE' });
FcmToken.belongsTo(User, { foreignKey: 'userId' });

// User 1 -> N AiApiKey
User.hasMany(AiApiKey, { foreignKey: 'userId', onDelete: 'CASCADE' });
AiApiKey.belongsTo(User, { foreignKey: 'userId' });

// User 1 -> N CardTransaction
User.hasMany(CardTransaction, { foreignKey: 'userId', onDelete: 'CASCADE' });
CardTransaction.belongsTo(User, { foreignKey: 'userId' });

// Card / PaymentMethod 1 -> N CardTransaction
Card.hasMany(CardTransaction, { foreignKey: 'cardId', onDelete: 'CASCADE' });
CardTransaction.belongsTo(Card, { foreignKey: 'cardId', as: 'card' });
PaymentMethod.hasMany(CardTransaction, { foreignKey: 'paymentMethodId', onDelete: 'SET NULL' });
CardTransaction.belongsTo(PaymentMethod, { foreignKey: 'paymentMethodId', as: 'paymentMethod' });

// User 1 -> N CardTransactionApiKey
User.hasMany(CardTransactionApiKey, { foreignKey: 'userId', onDelete: 'CASCADE' });
CardTransactionApiKey.belongsTo(User, { foreignKey: 'userId' });

// CashbackEvent 1 -> N RewardReceipt
User.hasMany(RewardReceipt, { foreignKey: 'userId', onDelete: 'CASCADE' });
RewardReceipt.belongsTo(User, { foreignKey: 'userId' });
CashbackEvent.hasMany(RewardReceipt, { foreignKey: 'eventId', as: 'receipts', onDelete: 'CASCADE' });
RewardReceipt.belongsTo(CashbackEvent, { foreignKey: 'eventId', as: 'event' });

// CashbackEvent N -> 1 Point: what the campaign pays out. No DB constraint,
// because the column is added to existing tables without one; deleting a
// point clears it in pointController.
CashbackEvent.belongsTo(Point, { foreignKey: 'pointId', as: 'point', constraints: false });

// CashbackEvent <-> Card (M:N) via EventCard
CashbackEvent.belongsToMany(Card, {
  through: EventCard,
  foreignKey: 'eventId',
  otherKey: 'cardId',
  as: 'cards'
});
Card.belongsToMany(CashbackEvent, {
  through: EventCard,
  foreignKey: 'cardId',
  otherKey: 'eventId',
  as: 'events'
});

// CashbackEvent <-> PaymentMethod (M:N) via EventPaymentMethod
CashbackEvent.belongsToMany(PaymentMethod, {
  through: EventPaymentMethod,
  foreignKey: 'eventId',
  otherKey: 'paymentMethodId',
  as: 'paymentMethods'
});
PaymentMethod.belongsToMany(CashbackEvent, {
  through: EventPaymentMethod,
  foreignKey: 'paymentMethodId',
  otherKey: 'eventId',
  as: 'events'
});

// CardPerk N <-> N Card, CardPerk 1 -> N PerkClaim
User.hasMany(CardPerk, { foreignKey: 'userId', onDelete: 'CASCADE' });
CardPerk.belongsTo(User, { foreignKey: 'userId' });
CardPerk.belongsToMany(Card, { through: PerkCard, foreignKey: 'perkId', otherKey: 'cardId', as: 'cards', onDelete: 'CASCADE' });
Card.belongsToMany(CardPerk, { through: PerkCard, foreignKey: 'cardId', otherKey: 'perkId', as: 'perks', onDelete: 'CASCADE' });
CardPerk.hasMany(PerkClaim, { foreignKey: 'perkId', as: 'claims', onDelete: 'CASCADE' });
PerkClaim.belongsTo(CardPerk, { foreignKey: 'perkId', as: 'perk' });

module.exports = {
  sequelize,
  Sequelize,
  User,
  Point,
  PointHistory,
  PointExpiry,
  PointExpiryUsage,
  CashbackEvent,
  Card,
  PaymentMethod,
  EventCard,
  EventPaymentMethod,
  FcmToken,
  AiApiKey,
  CardTransaction,
  CardTransactionApiKey,
  RewardReceipt,
  CardPerk,
  PerkCard,
  PerkClaim
};
