import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase';
import { formatFirebaseWriteError } from '../utils/firebaseErrors';
import {
  getAdditionalTotal,
  getBasePrice,
  getItemSubtotal,
  getUnitPrice,
  normalizeAdditionalOptions,
  toMoneyNumber,
} from '../utils/orderItems';
import { requireAuthenticatedUser } from './firestoreService';

export const ORDER_STATUSES = [
  'pendiente_pago',
  'pagado',
  'en_preparacion',
  'listo',
  'entregado',
  'cancelado',
];

export const PAYMENT_STATUSES = ['pendiente', 'parcial', 'pagado'];
export const PAYMENT_METHODS = [null, 'efectivo', 'tarjeta', 'transferencia', 'qr'];

const ORDERS_COLLECTION = 'orders';
const ORDER_COUNTERS_COLLECTION = 'orderCounters';

const requireOrderDb = () => {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase no esta configurado. Revisa las variables .env.');
  }
  return db;
};

const runAuthenticatedOrderWrite = async (operation, context) => {
  requireAuthenticatedUser();
  try {
    return await operation();
  } catch (error) {
    console.error(`Firebase order write failed: ${context}`, error);
    throw new Error(formatFirebaseWriteError(error));
  }
};

const cleanArray = (value) => {
  if (Array.isArray(value)) return value.map((item) => String(item || '').trim()).filter(Boolean);
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};

const normalizePaymentMethod = (value) =>
  PAYMENT_METHODS.includes(value) ? value : null;

const normalizeStatus = (value, fallback = 'pendiente_pago') =>
  ORDER_STATUSES.includes(value || fallback)
    ? value || fallback
    : (() => {
        throw new Error(`Estado de pedido invalido: ${value}`);
      })();

const normalizePaymentStatus = (value, fallback = 'pendiente') => {
  const normalizedAliases = {
    pending: 'pendiente',
    partial: 'parcial',
    paid: 'pagado',
  };
  const normalized = normalizedAliases[value] || value || fallback;

  return PAYMENT_STATUSES.includes(normalized)
    ? normalized
    : (() => {
        throw new Error(`Estado de pago invalido: ${value}`);
      })();
};

const normalizeMoneyValue = (value) =>
  Math.max(0, Math.round(Number(value || 0)));

const normalizePartialPayment = (payment = {}) => {
  const amount = normalizeMoneyValue(payment.amount);
  if (amount <= 0) return null;

  return {
    method: normalizePaymentMethod(payment.method || payment.paymentMethod) || 'efectivo',
    amount,
    createdAt: payment.createdAt || new Date().toISOString(),
  };
};

const normalizePartialPayments = (value) =>
  Array.isArray(value) ? value.map(normalizePartialPayment).filter(Boolean) : [];

const getOrderTotalAmount = (order = {}) =>
  normalizeMoneyValue(order.totalAmount ?? order.total ?? 0);

const getPaymentState = (order = {}) => {
  const totalAmount = getOrderTotalAmount(order);
  const partialPayments = normalizePartialPayments(order.partialPayments);
  const paidAmount = normalizeMoneyValue(
    order.paidAmount ?? partialPayments.reduce((sum, payment) => sum + payment.amount, 0),
  );
  const pendingAmount = normalizeMoneyValue(
    order.pendingAmount ?? Math.max(0, totalAmount - paidAmount),
  );
  const paymentStatus = pendingAmount <= 0
    ? 'pagado'
    : paidAmount > 0
      ? 'parcial'
      : normalizePaymentStatus(order.paymentStatus, 'pendiente');

  return {
    totalAmount,
    paidAmount,
    pendingAmount,
    partialPayments,
    paymentStatus,
  };
};

const assertPartialPaymentAmount = (amount, pendingAmount) => {
  const normalizedAmount = normalizeMoneyValue(amount);

  if (normalizedAmount <= 0) {
    throw new Error('El monto a cobrar debe ser mayor que 0.');
  }

  if (normalizedAmount > pendingAmount) {
    throw new Error('El monto a cobrar no puede superar el saldo pendiente.');
  }

  return normalizedAmount;
};

export const getOrderDateId = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const formatOrderNumber = (sequence) =>
  String(Number(sequence || 0)).padStart(3, '0');

export const normalizeOrderItem = (item = {}) => {
  const quantity = Math.max(1, Number(item.quantity || 1));
  const additionalOptions = normalizeAdditionalOptions(item.additionalOptions || item.adicionales || item.additions);
  const additionalTotal = getAdditionalTotal({ ...item, additionalOptions });
  const basePrice =
    item.basePrice === undefined && item.priceBase === undefined && item.unitBasePrice === undefined && additionalTotal > 0
      ? Math.max(0, toMoneyNumber(item.unitPrice ?? item.price) - additionalTotal)
      : getBasePrice({ ...item, additionalOptions });
  const unitPrice = getUnitPrice({ ...item, basePrice, additionalOptions, additionalTotal });
  const subtotal = getItemSubtotal({ ...item, quantity, basePrice, additionalOptions, additionalTotal, unitPrice });

  return {
    productId: item.productId || item.id || '',
    name: item.name || '',
    category: item.category || item.categoryName || '',
    quantity,
    basePrice,
    additionalOptions,
    additionalTotal,
    unitPrice,
    subtotal,
    modifiers: cleanArray(item.modifiers),
    note: item.note || '',
  };
};

export const normalizeOrderPayload = (payload = {}) => {
  const items = (payload.items || []).map(normalizeOrderItem);
  const total = Number(payload.total ?? items.reduce((sum, item) => sum + item.subtotal, 0));
  const status = normalizeStatus(payload.status);
  const paymentStatus = normalizePaymentStatus(
    payload.paymentStatus,
    status === 'pagado' ? 'pagado' : 'pendiente',
  );
  const partialPayments = normalizePartialPayments(payload.partialPayments);
  const partialPaidAmount = partialPayments.reduce((sum, payment) => sum + payment.amount, 0);
  const paidAmount = normalizeMoneyValue(
    payload.paidAmount ?? (paymentStatus === 'pagado' ? total : partialPaidAmount),
  );
  const pendingAmount = normalizeMoneyValue(
    payload.pendingAmount ?? Math.max(0, total - paidAmount),
  );

  return {
    orderNumber: payload.orderNumber || '',
    customerName: String(payload.customerName || payload.orderName || '').trim(),
    takeAway: Boolean(payload.takeAway),
    status,
    items,
    total,
    totalAmount: normalizeMoneyValue(payload.totalAmount ?? total),
    paidAmount,
    pendingAmount,
    partialPayments,
    paymentStatus,
    paymentMethod: normalizePaymentMethod(payload.paymentMethod),
    note: payload.note || '',
    createdBy: payload.createdBy || 'barista',
    source: payload.source || 'barista_panel',
  };
};

const normalizeOrderUpdatePayload = (payload = {}) => {
  const update = { ...payload };

  if ('items' in update) {
    update.items = update.items.map(normalizeOrderItem);
    update.total = Number(update.total ?? update.items.reduce((sum, item) => sum + item.subtotal, 0));
  } else if ('total' in update) {
    update.total = Number(update.total || 0);
  }

  if ('status' in update) update.status = normalizeStatus(update.status, null);
  if ('paymentStatus' in update) update.paymentStatus = normalizePaymentStatus(update.paymentStatus, null);
  if ('paymentMethod' in update) update.paymentMethod = normalizePaymentMethod(update.paymentMethod);
  if ('partialPayments' in update) update.partialPayments = normalizePartialPayments(update.partialPayments);
  if ('totalAmount' in update) update.totalAmount = normalizeMoneyValue(update.totalAmount);
  if ('paidAmount' in update) update.paidAmount = normalizeMoneyValue(update.paidAmount);
  if ('pendingAmount' in update) update.pendingAmount = normalizeMoneyValue(update.pendingAmount);
  if ('customerName' in update || 'orderName' in update) {
    update.customerName = String(update.customerName || update.orderName || '').trim();
    delete update.orderName;
  }
  if ('takeAway' in update) update.takeAway = Boolean(update.takeAway);

  return update;
};

export const orderService = {
  list: async () => {
    const database = requireOrderDb();
    const snapshot = await getDocs(query(collection(database, ORDERS_COLLECTION), orderBy('createdAt', 'desc')));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  },

  get: async (id) => {
    const database = requireOrderDb();
    const snapshot = await getDoc(doc(database, ORDERS_COLLECTION, id));
    return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
  },

  create: async (payload = {}) => {
    const database = requireOrderDb();
    const orderDate = payload.orderDate || getOrderDateId();

    return runAuthenticatedOrderWrite(async () => {
      const counterRef = doc(database, ORDER_COUNTERS_COLLECTION, orderDate);
      const orderRef = doc(collection(database, ORDERS_COLLECTION));

      return runTransaction(database, async (transaction) => {
        const counterSnapshot = await transaction.get(counterRef);
        const nextSequence = Number(counterSnapshot.data()?.lastNumber || 0) + 1;
        const orderNumber = formatOrderNumber(nextSequence);
        const order = normalizeOrderPayload({
          ...payload,
          orderNumber,
        });
        const timestamp = serverTimestamp();

        transaction.set(
          counterRef,
          {
            date: orderDate,
            lastNumber: nextSequence,
            updatedAt: timestamp,
          },
          { merge: true },
        );
        transaction.set(orderRef, {
          ...order,
          orderDate,
          orderSequence: nextSequence,
          createdAt: timestamp,
          updatedAt: timestamp,
        });

        return {
          id: orderRef.id,
          orderNumber,
          orderDate,
          orderSequence: nextSequence,
        };
      });
    }, 'create order');
  },

  update: async (id, payload) => {
    const database = requireOrderDb();
    const update = normalizeOrderUpdatePayload(payload);
    return runAuthenticatedOrderWrite(
      () =>
        setDoc(
          doc(database, ORDERS_COLLECTION, id),
          {
            ...update,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        ),
      `update order ${id}`,
    );
  },

  updateStatus: (id, status) =>
    orderService.update(id, { status }),

  updatePayment: async (id, { paymentStatus = 'pagado', paymentMethod = null } = {}) => {
    const normalizedStatus = normalizePaymentStatus(paymentStatus);
    const normalizedMethod = normalizePaymentMethod(paymentMethod) || 'efectivo';

    if (normalizedStatus !== 'pagado') {
      return orderService.update(id, {
        paymentStatus: normalizedStatus,
        paymentMethod: normalizedMethod,
      });
    }

    const database = requireOrderDb();

    return runAuthenticatedOrderWrite(async () => {
      const orderRef = doc(database, ORDERS_COLLECTION, id);

      return runTransaction(database, async (transaction) => {
        const snapshot = await transaction.get(orderRef);
        if (!snapshot.exists()) throw new Error('Pedido no encontrado.');

        const order = snapshot.data();
        const paymentState = getPaymentState(order);
        const remainingAmount = normalizeMoneyValue(paymentState.totalAmount - paymentState.paidAmount);
        const partialPayments = [...paymentState.partialPayments];

        if (partialPayments.length > 0 && remainingAmount > 0) {
          partialPayments.push({
            method: normalizedMethod,
            amount: remainingAmount,
            createdAt: new Date().toISOString(),
          });
        }

        transaction.set(
          orderRef,
          {
            totalAmount: paymentState.totalAmount,
            paidAmount: paymentState.totalAmount,
            pendingAmount: 0,
            partialPayments,
            paymentStatus: 'pagado',
            paymentMethod: normalizedMethod,
            status: 'pagado',
            paidAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      });
    }, `update payment ${id}`);
  },

  registerPartialPayment: async (id, { amount, method } = {}) => {
    const normalizedMethod = normalizePaymentMethod(method) || 'efectivo';
    const database = requireOrderDb();

    return runAuthenticatedOrderWrite(async () => {
      const orderRef = doc(database, ORDERS_COLLECTION, id);

      return runTransaction(database, async (transaction) => {
        const snapshot = await transaction.get(orderRef);
        if (!snapshot.exists()) throw new Error('Pedido no encontrado.');

        const order = snapshot.data();
        const paymentState = getPaymentState(order);
        const paymentAmount = assertPartialPaymentAmount(amount, paymentState.pendingAmount);
        const partialPayments = [
          ...paymentState.partialPayments,
          {
            method: normalizedMethod,
            amount: paymentAmount,
            createdAt: new Date().toISOString(),
          },
        ];
        const paidAmount = normalizeMoneyValue(paymentState.paidAmount + paymentAmount);
        const pendingAmount = normalizeMoneyValue(Math.max(0, paymentState.totalAmount - paidAmount));
        const isFullyPaid = pendingAmount <= 0;

        transaction.set(
          orderRef,
          {
            totalAmount: paymentState.totalAmount,
            paidAmount: isFullyPaid ? paymentState.totalAmount : paidAmount,
            pendingAmount: isFullyPaid ? 0 : pendingAmount,
            partialPayments,
            paymentStatus: isFullyPaid ? 'pagado' : 'parcial',
            paymentMethod: isFullyPaid ? normalizedMethod : order.paymentMethod || null,
            ...(isFullyPaid ? { status: 'pagado', paidAt: serverTimestamp() } : {}),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      });
    }, `register partial payment ${id}`);
  },

  cancel: (id) =>
    orderService.update(id, {
      status: 'cancelado',
    }),

  cancelByBarista: (id) =>
    orderService.update(id, {
      status: 'cancelado',
      cancelledBy: 'barista',
      cancelledAt: serverTimestamp(),
      deletedFromBaristaView: true,
    }),
};
