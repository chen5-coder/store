import { useEffect, useRef, useState } from "react";
import {
  collection,
  updateDoc,
  deleteDoc,
  setDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  increment,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import "./App.css";
import "./App.polish.css";
import {
  clearStoredSession,
  getRegisteredAccountCount,
  getStoredSession,
  loginLocalAccount,
  registerLocalAccount,
} from "./localAuth";

const CATEGORIES = ["Snacks", "Drinks", "Supplies", "Others"];

// Legacy Chinese category values stored in older Firestore records
const LEGACY_CATEGORY_MAP = {
  全部: "All",
  零食: "Snacks",
  饮料: "Drinks",
  日用品: "Supplies",
  其他: "Others",
};

const CATEGORY_META = {
  All: { emoji: "✨", label: "All" },
  Snacks: { emoji: "🍪", label: "Snacks" },
  Drinks: { emoji: "🧋", label: "Drinks" },
  Supplies: { emoji: "🧴", label: "Daily Supplies" },
  Others: { emoji: "🎀", label: "Others" },
};

function normalizeCategory(rawCat) {
  if (LEGACY_CATEGORY_MAP[rawCat]) return LEGACY_CATEGORY_MAP[rawCat];
  return CATEGORIES.includes(rawCat) ? rawCat : "Others";
}

const QUICK_QTY_CHIPS = [1, 5, 10, 24];

const QUICK_NOTES = {
  in: ["Restock purchase", "Wholesale pickup", "Supplier delivery"],
  out: ["Counter sale", "Regular customer pickup", "Packed for delivery"],
};

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getOffsetDateKey(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return getLocalDateKey(d);
}

function getLastNDaysKeys(days = 7) {
  const keys = [];
  const base = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    keys.push(getLocalDateKey(d));
  }
  return keys;
}

function getTimeString(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function generateReceiptNo(dateKeyStr) {
  const now = new Date();
  const cleanDate = (dateKeyStr || getLocalDateKey(now)).replace(/-/g, "");
  const stamp = `${cleanDate}-${String(now.getHours()).padStart(2, "0")}${String(
    now.getMinutes()
  ).padStart(2, "0")}`;
  const rand = Math.floor(100 + Math.random() * 900);
  return `RC-${stamp}-${rand}`;
}

function formatMoney(value) {
  return Number(value || 0).toFixed(2);
}

function getCategoryEmoji(cat) {
  return (CATEGORY_META[cat] || CATEGORY_META["Others"]).emoji;
}

function fileToThumb(file, size = 400) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const ratio = Math.min(1, size / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * ratio);
      c.height = Math.round(img.height * ratio);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.78));
    };
    img.onerror = reject;
    img.src = url;
  });
}

function PhotoPicker({ value, emoji, onChange }) {
  const [status, setStatus] = useState("idle"); // "idle" | "loading" | "uploaded" | "error"

  const pick = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setStatus("loading");
    try {
      const thumb = await fileToThumb(f);
      onChange(thumb);
      setStatus("uploaded");
    } catch {
      setStatus("error");
    }
    e.target.value = "";
  };

  const handleRemove = () => {
    onChange("");
    setStatus("idle");
  };

  return (
    <div className="photo-picker">
      <div className="photo-preview">
        {value ? <img src={value} alt="Product photo" /> : emoji}
        {value && <span className="photo-check-badge" aria-label="Uploaded">✓</span>}
      </div>
      <div className="photo-actions">
        <label className="photo-btn">
          {status === "loading"
            ? "⏳ Processing..."
            : value
            ? "📷 Change photo"
            : "📷 Take photo / Choose image"}
          <input
            type="file"
            accept="image/*"
            disabled={status === "loading"}
            onChange={pick}
          />
        </label>
        {value && (
          <button
            type="button"
            className="photo-btn photo-btn--ghost"
            onClick={handleRemove}
          >
            Remove
          </button>
        )}
        {value && status !== "loading" && (
          <span className="photo-status-text photo-status-text--ok">✓ Photo uploaded</span>
        )}
        {status === "error" && (
          <span className="photo-status-text photo-status-text--err">
            ⚠️ Could not read image (try JPG/PNG)
          </span>
        )}
      </div>
    </div>
  );
}

function AuthScreen({ onLoginSuccess }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [registeredCount, setRegisteredCount] = useState(() => getRegisteredAccountCount());

  const switchMode = (nextMode) => {
    if (mode === nextMode) return;
    setMode(nextMode);
    setErrorMsg("");
    setSuccessMsg("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setAuthSubmitting(true);

    try {
      if (mode === "register") {
        const res = await registerLocalAccount({ account, password, confirmPassword });
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
        setRegisteredCount(getRegisteredAccountCount());
        setMode("login");
        setAccount(res.accountName);
        setPassword("");
        setConfirmPassword("");
        setShowPassword(false);
        setShowConfirmPassword(false);
        setSuccessMsg("🎉 Registration successful! Please log in with the password you just set.");
        return;
      }

      const res = await loginLocalAccount({ account, password });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      onLoginSuccess(res.session);
    } finally {
      setAuthSubmitting(false);
    }
  };

  return (
    <div className="pastel-shell">
      <div className="bg-blob bg-blob-1" aria-hidden="true" />
      <div className="bg-blob bg-blob-2" aria-hidden="true" />
      <div className="bg-blob bg-blob-3" aria-hidden="true" />

      <main className="auth-stage">
        <section className="auth-card" aria-label="Local account login and registration">
          <div className="auth-brand">
            <div className="brand-mascot" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
                <path
                  d="M5 14C5 10.6863 7.68629 8 11 8H21C24.3137 8 27 10.6863 27 14V15H5V14Z"
                  fill="#FF8FB1"
                />
                <rect
                  x="7"
                  y="15"
                  width="18"
                  height="11"
                  rx="3.5"
                  fill="#FFFDF9"
                  stroke="#D94F78"
                  strokeWidth="2"
                />
                <path d="M12 20H20" stroke="#57C99F" strokeWidth="2.4" strokeLinecap="round" />
                <circle cx="16" cy="6" r="2.5" fill="#FFD166" />
              </svg>
            </div>
            <div>
              <h1 className="brand-title">Stock Ledger</h1>
              <p className="auth-subtitle">Log in or register an account to open your dashboard</p>
            </div>
          </div>

          <div className="auth-mode-tabs" role="tablist" aria-label="Switch between login and registration">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => switchMode("login")}
              className={`auth-mode-btn ${mode === "login" ? "is-active" : ""}`}
            >
              🔑 Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              onClick={() => switchMode("register")}
              className={`auth-mode-btn ${mode === "register" ? "is-active" : ""}`}
            >
              ✨ Register an account
            </button>
          </div>

          {mode === "login" && registeredCount === 0 && !errorMsg && !successMsg && (
            <div className="auth-notice auth-notice--tip">
              🍮 First time here? Tap "Register an account" above to create a local login account first.
            </div>
          )}

          {successMsg && (
            <div className="auth-notice auth-notice--success" role="status">
              {successMsg}
            </div>
          )}

          {errorMsg && (
            <div className="auth-notice auth-notice--error" role="alert">
              ⚠️ {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="auth-form" noValidate>
            <div className="field-group">
              <label className="field-label" htmlFor="auth-account">
                Account name / Email *
              </label>
              <input
                id="auth-account"
                type="text"
                autoComplete="username"
                placeholder="e.g. mystore or shop@example.com"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="auth-password">
                Password *
              </label>
              <div className="auth-password-wrap">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  placeholder={
                    mode === "register"
                      ? "At least 6 characters, no spaces"
                      : "Enter the password you registered with"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="cute-input cute-input--box auth-password-input"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="auth-eye-btn"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? "🙈" : "👁️"}
                </button>
              </div>
            </div>

            {mode === "register" && (
              <div className="field-group">
                <label className="field-label" htmlFor="auth-confirm-password">
                  Confirm password *
                </label>
                <div className="auth-password-wrap">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Re-enter the same password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="cute-input cute-input--box auth-password-input"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="auth-eye-btn"
                    aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                  >
                    {showConfirmPassword ? "🙈" : "👁️"}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="primary-cute-btn auth-submit-btn"
            >
              {authSubmitting
                ? mode === "register"
                  ? "Encrypting and saving..."
                  : "Verifying..."
                : mode === "register"
                ? "✨ Create account"
                : "🔑 Log in to dashboard"}
            </button>
          </form>

          <p className="auth-footnote">
            🔐 Accounts and salted password hashes are stored only in this browser's localStorage —
            they are never uploaded to any external account database.
          </p>
        </section>
      </main>
    </div>
  );
}

function InventoryApp({ currentUser, onLogout }) {
  const userKey = encodeURIComponent(currentUser.accountKey);
  const productsCol = collection(db, "users", userKey, "products");
  const logsCol = collection(db, "users", userKey, "stock_logs");
  const billsCol = collection(db, "users", userKey, "daily_bills");

  const [products, setProducts] = useState([]);
  const [logs, setLogs] = useState([]);
  const [bills, setBills] = useState([]);

  const [tab, setTab] = useState("stock"); // "stock" | "add" | "bills" | "logs"
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [sortBy, setSortBy] = useState("newest"); // "newest" | "lowFirst" | "highMargin"
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [logTypeFilter, setLogTypeFilter] = useState("all"); // "all" | "in" | "out"
  const [expandedBillId, setExpandedBillId] = useState(null);

  // Currently selected day on the 7-day trend chart
  const [selectedTrendDate, setSelectedTrendDate] = useState(() => getLocalDateKey());

  // Leaderboard toggle state
  const [rankMetric, setRankMetric] = useState("qty"); // "qty" | "profit"
  const [rankScope, setRankScope] = useState("all"); // "all" | "today"

  // Batch checkout cart & digital receipt state
  const [cart, setCart] = useState([]);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [cartDate, setCartDate] = useState(() => getLocalDateKey());
  const [customerName, setCustomerName] = useState("");
  const [activeReceipt, setActiveReceipt] = useState(null);

  // Add-product form state
  const [name, setName] = useState("");
  const [image, setImage] = useState(""); // new product photo
  const [category, setCategory] = useState("Drinks");
  const [stock, setStock] = useState("");
  const [minStock, setMinStock] = useState("5");
  const [costPrice, setCostPrice] = useState("");
  const [sellPrice, setSellPrice] = useState("");
  const [addDate, setAddDate] = useState(() => getLocalDateKey());

  // Per-product stock in / out pricing modal state
  const [activeAction, setActiveAction] = useState(null);
  const [actionDate, setActionDate] = useState(() => getLocalDateKey());
  const [qtyInput, setQtyInput] = useState("1");
  const [unitPriceInput, setUnitPriceInput] = useState("");
  const [totalAmountInput, setTotalAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");

  // Edit / delete product modal state
  const [editingProduct, setEditingProduct] = useState(null);
  const [editName, setEditName] = useState("");
  const [editImage, setEditImage] = useState(""); // edited photo
  const [editCategory, setEditCategory] = useState("Others");
  const [editMinStock, setEditMinStock] = useState("5");
  const [editCostPrice, setEditCostPrice] = useState("");
  const [editSellPrice, setEditSellPrice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Edit / undo transaction modal state
  const [editingLog, setEditingLog] = useState(null);
  const [editLogDate, setEditLogDate] = useState(() => getLocalDateKey());
  const [editLogType, setEditLogType] = useState("out");
  const [editLogQty, setEditLogQty] = useState("1");
  const [editLogUnitPrice, setEditLogUnitPrice] = useState("");
  const [editLogAmount, setEditLogAmount] = useState("");
  const [editLogNote, setEditLogNote] = useState("");
  const [confirmDeleteLog, setConfirmDeleteLog] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const tipTimerRef = useRef(null);

  const showTip = (text) => {
    setMessage(text);
    if (tipTimerRef.current) {
      clearTimeout(tipTimerRef.current);
    }
    tipTimerRef.current = setTimeout(() => {
      setMessage("");
      tipTimerRef.current = null;
    }, 3000);
  };

  useEffect(() => {
    setProducts([]);
    setLogs([]);
    setBills([]);
    setCart([]);

    const userProductsCol = collection(db, "users", userKey, "products");
    const userLogsCol = collection(db, "users", userKey, "stock_logs");
    const userBillsCol = collection(db, "users", userKey, "daily_bills");

    const todayKey = getLocalDateKey();
    setDoc(
      doc(userBillsCol, todayKey),
      {
        dateKey: todayKey,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch((err) => console.error("Failed to initialize today's bill:", err));

    const qProducts = query(userProductsCol, orderBy("createdAt", "desc"));
    const unsubProducts = onSnapshot(qProducts, (snap) => {
      setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const qLogs = query(userLogsCol, orderBy("createdAt", "desc"));
    const unsubLogs = onSnapshot(qLogs, (snap) => {
      setLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const qBills = query(userBillsCol, orderBy("dateKey", "desc"));
    const unsubBills = onSnapshot(qBills, (snap) => {
      setBills(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubProducts();
      unsubLogs();
      unsubBills();
      if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    };
  }, [userKey]);

  // =========================================================
  // Batch checkout cart logic (supports a custom date)
  // =========================================================
  const handleAddToCart = (product) => {
    const available = Number(product.stock || 0);
    if (available <= 0) {
      showTip("This product is sold out and cannot be added to the bag");
      return;
    }

    setCart((prev) => {
      const existing = prev.find((c) => c.productId === product.id);
      if (existing) {
        if (existing.qty >= available) {
          showTip(`"${product.name}" is limited to ${available} units (stock cap reached)`);
          return prev;
        }
        showTip(`Added to checkout bag: ${product.name} (${existing.qty + 1} total)`);
        return prev.map((c) =>
          c.productId === product.id
            ? {
                ...c,
                qty: c.qty + 1,
                maxStock: available,
                image: product.imageUrl || c.image || null,
              }
            : c
        );
      }

      const defaultSell =
        product.sellPrice != null && !Number.isNaN(Number(product.sellPrice))
          ? Number(product.sellPrice)
          : 0;
      showTip(`Added to checkout bag: ${product.name}`);
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          category: normalizeCategory(product.category),
          image: product.imageUrl || null,
          maxStock: available,
          qty: 1,
          unitPrice: defaultSell,
        },
      ];
    });
  };

  const openCartDrawer = () => {
    setCartDate(getLocalDateKey());
    setCartModalOpen(true);
  };

  const updateCartItemQty = (productId, delta) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.productId !== productId) return c;
          const liveProd = products.find((p) => p.id === productId);
          const maxAllowed = liveProd ? Number(liveProd.stock || 0) : c.maxStock;
          const nextQty = c.qty + delta;
          if (nextQty > maxAllowed) {
            showTip(`Only ${maxAllowed} units left in stock`);
            return c;
          }
          return { ...c, qty: nextQty, maxStock: maxAllowed };
        })
        .filter((c) => c.qty > 0)
    );
  };

  const updateCartItemPrice = (productId, rawPrice) => {
    const parsed = rawPrice === "" ? 0 : Math.max(0, Number(rawPrice));
    setCart((prev) =>
      prev.map((c) =>
        c.productId === productId ? { ...c, unitPrice: Number.isNaN(parsed) ? 0 : parsed } : c
      )
    );
  };

  const cartTotalQty = cart.reduce((sum, item) => sum + item.qty, 0);
  const cartTotalAmount = cart.reduce((sum, item) => sum + item.qty * Number(item.unitPrice || 0), 0);

  const handleCheckoutCart = async (e) => {
    e.preventDefault();
    if (cart.length === 0) return;

    for (const item of cart) {
      const liveProd = products.find((p) => p.id === item.productId);
      const currentStock = liveProd ? Number(liveProd.stock || 0) : 0;
      if (currentStock < item.qty) {
        showTip(`Not enough stock for "${item.name}" (only ${currentStock} left) — adjust the quantity first`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const now = new Date();
      const targetDateKey = cartDate || getLocalDateKey(now);
      const timeStr = targetDateKey === getLocalDateKey(now) ? getTimeString(now) : "Backdated";
      const receiptNo = generateReceiptNo(targetDateKey);
      const buyer = customerName.trim() || "Walk-in customer";
      const batch = writeBatch(db);

      let batchOutQty = 0;
      let batchOutAmount = 0;
      const receiptLines = [];

      cart.forEach((item) => {
        const unitPrice = Number(item.unitPrice || 0);
        const subtotal = Number((item.qty * unitPrice).toFixed(2));
        batchOutQty += item.qty;
        batchOutAmount += subtotal;

        const prodPatch = {
          stock: increment(-item.qty),
          updatedAt: serverTimestamp(),
        };
        if (unitPrice > 0) {
          prodPatch.sellPrice = unitPrice;
        }
        batch.update(doc(productsCol, item.productId), prodPatch);

        const logRef = doc(logsCol);
        batch.set(logRef, {
          productId: item.productId,
          productName: item.name,
          category: item.category || "Others",
          type: "out",
          quantity: item.qty,
          unitPrice,
          amount: subtotal,
          note: `Receipt ${receiptNo} · ${buyer}`,
          receiptNo,
          buyerName: buyer,
          dateKey: targetDateKey,
          createdAt: serverTimestamp(),
        });

        receiptLines.push({
          name: item.name,
          category: item.category || "Others",
          qty: item.qty,
          unitPrice,
          subtotal,
        });
      });

      const roundedTotal = Number(batchOutAmount.toFixed(2));

      batch.set(
        doc(billsCol, targetDateKey),
        {
          dateKey: targetDateKey,
          outCount: increment(batchOutQty),
          outAmount: increment(roundedTotal),
          moveCount: increment(cart.length),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();

      setActiveReceipt({
        receiptNo,
        dateKey: targetDateKey,
        timeStr,
        buyer,
        items: receiptLines,
        totalQty: batchOutQty,
        totalAmount: roundedTotal,
      });

      setCart([]);
      setCustomerName("");
      setCartModalOpen(false);
      showTip(`Checkout complete! Recorded on the ${targetDateKey} bill and a receipt was generated`);
    } catch (err) {
      console.error(err);
      showTip("Batch checkout failed — please try again later");
    } finally {
      setSubmitting(false);
    }
  };

  const openReceiptFromLog = (targetLog) => {
    if (!targetLog.receiptNo) return;
    const sameReceiptLogs = logs.filter((l) => l.receiptNo === targetLog.receiptNo);
    const items = sameReceiptLogs.map((l) => ({
      name: l.productName,
      category: normalizeCategory(l.category),
      qty: Number(l.quantity || 1),
      unitPrice: Number(l.unitPrice || 0),
      subtotal: Number(l.amount || 0),
    }));
    const totalQty = items.reduce((s, i) => s + i.qty, 0);
    const totalAmount = items.reduce((s, i) => s + i.subtotal, 0);

    setActiveReceipt({
      receiptNo: targetLog.receiptNo,
      dateKey: targetLog.dateKey || getLocalDateKey(),
      timeStr: "",
      buyer: targetLog.buyerName || "Walk-in customer",
      items,
      totalQty,
      totalAmount,
    });
  };

  const handleCopyReceiptText = async () => {
    if (!activeReceipt) return;
    const itemLines = activeReceipt.items
      .map(
        (it, idx) =>
          `${idx + 1}. ${it.name} × ${it.qty}  (@${formatMoney(it.unitPrice)}) = ${formatMoney(
            it.subtotal
          )}`
      )
      .join("\n");

    const text = [
      `🧁 Stock Ledger Shop · Digital Receipt`,
      `Receipt No.: ${activeReceipt.receiptNo}`,
      `Date: ${activeReceipt.dateKey} ${activeReceipt.timeStr}`,
      `Customer: ${activeReceipt.buyer}`,
      `------------------------`,
      itemLines,
      `------------------------`,
      `${activeReceipt.totalQty} items | Total: ${formatMoney(activeReceipt.totalAmount)}`,
      `Thank you for your purchase — come again soon ✨`,
    ].join("\n");

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showTip("Receipt copied! You can paste it straight to the customer");
      } else {
        showTip("This browser does not support automatic copying");
      }
    } catch {
      showTip("Copy failed — please check clipboard permissions");
    }
  };

  // =========================================================
  // Per-product stock in / out modal logic (supports a custom date)
  // =========================================================
  const populateActionPricing = (product, type, qtyValue = 1) => {
    const rawDefault = type === "in" ? product.costPrice : product.sellPrice;
    const defaultPrice = rawDefault != null ? Number(rawDefault) : null;
    const hasValidPrice =
      defaultPrice !== null && !Number.isNaN(defaultPrice) && defaultPrice >= 0;

    setUnitPriceInput(hasValidPrice ? String(defaultPrice) : "");
    setTotalAmountInput(hasValidPrice ? (qtyValue * defaultPrice).toFixed(2) : "");
  };

  const openStockModal = (product, type) => {
    const initialQty = 1;
    setActiveAction({ product, type });
    setActionDate(getLocalDateKey());
    setQtyInput(String(initialQty));
    populateActionPricing(product, type, initialQty);
    setNoteInput("");
  };

  const switchActionMode = (nextType) => {
    if (!activeAction || activeAction.type === nextType) return;
    if (nextType === "out" && Number(activeAction.product.stock) <= 0) {
      showTip("Current stock is 0 — cannot switch to stock out right now");
      return;
    }
    const parsedQty = Number(qtyInput);
    const safeQty = Number.isInteger(parsedQty) && parsedQty > 0 ? parsedQty : 1;
    setActiveAction({ ...activeAction, type: nextType });
    populateActionPricing(activeAction.product, nextType, safeQty);
  };

  const updateQuantity = (nextQtyStr) => {
    setQtyInput(nextQtyStr);
    const qty = Number(nextQtyStr);
    const priceNum = Number(unitPriceInput);
    if (
      Number.isInteger(qty) &&
      qty > 0 &&
      unitPriceInput.trim() !== "" &&
      !Number.isNaN(priceNum) &&
      priceNum >= 0
    ) {
      setTotalAmountInput((qty * priceNum).toFixed(2));
    }
  };

  const stepQuantity = (delta) => {
    const current = Number(qtyInput);
    const base = Number.isInteger(current) && current > 0 ? current : 0;
    const next = Math.max(1, base + delta);
    updateQuantity(String(next));
  };

  const handleUnitPriceChange = (val) => {
    setUnitPriceInput(val);
    const qty = Number(qtyInput);
    const priceNum = Number(val);
    if (val.trim() === "") {
      setTotalAmountInput("");
      return;
    }
    if (Number.isInteger(qty) && qty > 0 && !Number.isNaN(priceNum) && priceNum >= 0) {
      setTotalAmountInput((qty * priceNum).toFixed(2));
    }
  };

  // =========================================================
  // Edit / delete product logic
  // =========================================================
  const openEditModal = (product) => {
    setEditingProduct(product);
    setEditName(product.name || "");
    setEditImage(product.imageUrl || "");
    setEditCategory(normalizeCategory(product.category));
    setEditMinStock(String(product.minStock ?? 5));
    setEditCostPrice(product.costPrice != null ? String(product.costPrice) : "");
    setEditSellPrice(product.sellPrice != null ? String(product.sellPrice) : "");
    setConfirmDelete(false);
  };

  const handleSaveEditProduct = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;

    const cleanName = editName.trim();
    const threshold = Number(editMinStock);
    const parsedCost = editCostPrice.trim() === "" ? null : Number(editCostPrice);
    const parsedSell = editSellPrice.trim() === "" ? null : Number(editSellPrice);

    if (!cleanName) {
      showTip("Product name cannot be empty");
      return;
    }
    if (Number.isNaN(threshold) || threshold < 0) {
      showTip("Alert level must be a number greater than or equal to 0");
      return;
    }
    if (parsedCost !== null && (Number.isNaN(parsedCost) || parsedCost < 0)) {
      showTip("Cost price must be a number greater than or equal to 0");
      return;
    }
    if (parsedSell !== null && (Number.isNaN(parsedSell) || parsedSell < 0)) {
      showTip("Selling price must be a number greater than or equal to 0");
      return;
    }

    setSubmitting(true);
    try {
      await updateDoc(doc(productsCol, editingProduct.id), {
        name: cleanName,
        imageUrl: editImage || null,
        category: editCategory,
        minStock: threshold,
        costPrice: parsedCost,
        sellPrice: parsedSell,
        updatedAt: serverTimestamp(),
      });
      setEditingProduct(null);
      showTip(`Product updated: ${cleanName}`);
    } catch (err) {
      console.error(err);
      showTip("Update failed — please try again later");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!editingProduct) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    setSubmitting(true);
    try {
      const targetName = editingProduct.name;
      await deleteDoc(doc(productsCol, editingProduct.id));
      setEditingProduct(null);
      setConfirmDelete(false);
      showTip(`Product deleted: ${targetName} (historical records are preserved)`);
    } catch (err) {
      console.error(err);
      showTip("Delete failed — please try again later");
    } finally {
      setSubmitting(false);
    }
  };

  // =========================================================
  // Edit / undo transaction logic
  // =========================================================
  const openEditLogModal = (log) => {
    setEditingLog(log);
    setEditLogDate(log.dateKey || getLocalDateKey());
    setEditLogType(log.type === "in" ? "in" : "out");
    setEditLogQty(String(log.quantity || 1));
    setEditLogUnitPrice(log.unitPrice != null ? String(log.unitPrice) : "");
    setEditLogAmount(log.amount != null ? String(log.amount) : "");
    setEditLogNote(log.note || "");
    setConfirmDeleteLog(false);
  };

  const updateEditLogQty = (val) => {
    setEditLogQty(val);
    const q = Number(val);
    const p = Number(editLogUnitPrice);
    if (
      Number.isInteger(q) &&
      q > 0 &&
      editLogUnitPrice.trim() !== "" &&
      !Number.isNaN(p) &&
      p >= 0
    ) {
      setEditLogAmount((q * p).toFixed(2));
    }
  };

  const handleEditLogPriceChange = (val) => {
    setEditLogUnitPrice(val);
    const q = Number(editLogQty);
    const p = Number(val);
    if (val.trim() === "") {
      setEditLogAmount("");
      return;
    }
    if (Number.isInteger(q) && q > 0 && !Number.isNaN(p) && p >= 0) {
      setEditLogAmount((q * p).toFixed(2));
    }
  };

  const handleSaveEditLog = async (e) => {
    e.preventDefault();
    if (!editingLog) return;

    const newQty = Number(editLogQty);
    const newUnitPrice = editLogUnitPrice.trim() === "" ? null : Number(editLogUnitPrice);
    const newAmount = editLogAmount.trim() === "" ? 0 : Number(editLogAmount);

    if (!Number.isInteger(newQty) || newQty <= 0) {
      showTip("Quantity must be an integer greater than 0");
      return;
    }
    if (newUnitPrice !== null && (Number.isNaN(newUnitPrice) || newUnitPrice < 0)) {
      showTip("Unit price cannot be negative");
      return;
    }
    if (Number.isNaN(newAmount) || newAmount < 0) {
      showTip("Amount cannot be negative");
      return;
    }

    const oldQty = Number(editingLog.quantity || 0);
    const oldAmount = Number(editingLog.amount || 0);
    const oldType = editingLog.type === "in" ? "in" : "out";
    const oldDateKey = editingLog.dateKey || getLocalDateKey();
    const newDateKey = editLogDate || oldDateKey;

    const linkedProduct = editingLog.productId
      ? products.find((p) => p.id === editingLog.productId)
      : null;

    const revertStockDelta = oldType === "in" ? -oldQty : oldQty;
    const applyStockDelta = editLogType === "in" ? newQty : -newQty;
    const netStockDelta = revertStockDelta + applyStockDelta;

    if (linkedProduct && Number(linkedProduct.stock || 0) + netStockDelta < 0) {
      showTip(
        `Not enough stock to apply this change! Stock would become ${
          Number(linkedProduct.stock || 0) + netStockDelta
        }`
      );
      return;
    }

    setSubmitting(true);
    try {
      const batch = writeBatch(db);
      const roundedNewAmt = Number(newAmount.toFixed(2));

      batch.update(doc(logsCol, editingLog.id), {
        dateKey: newDateKey,
        type: editLogType,
        quantity: newQty,
        unitPrice: newUnitPrice,
        amount: editLogAmount.trim() === "" ? null : roundedNewAmt,
        note: editLogNote.trim() || (editLogType === "in" ? "Stock-in restock" : "Stock-out / sale"),
        updatedAt: serverTimestamp(),
      });

      if (linkedProduct && netStockDelta !== 0) {
        batch.update(doc(productsCol, linkedProduct.id), {
          stock: increment(netStockDelta),
          updatedAt: serverTimestamp(),
        });
      }

      if (oldDateKey === newDateKey) {
        const billPatch = { updatedAt: serverTimestamp() };
        if (oldType === editLogType) {
          const diffQty = newQty - oldQty;
          const diffAmt = Number((roundedNewAmt - oldAmount).toFixed(2));
          if (editLogType === "in") {
            billPatch.inCount = increment(diffQty);
            billPatch.inAmount = increment(diffAmt);
          } else {
            billPatch.outCount = increment(diffQty);
            billPatch.outAmount = increment(diffAmt);
          }
        } else if (oldType === "in") {
          billPatch.inCount = increment(-oldQty);
          billPatch.inAmount = increment(-oldAmount);
          billPatch.outCount = increment(newQty);
          billPatch.outAmount = increment(roundedNewAmt);
        } else {
          billPatch.outCount = increment(-oldQty);
          billPatch.outAmount = increment(-oldAmount);
          billPatch.inCount = increment(newQty);
          billPatch.inAmount = increment(roundedNewAmt);
        }
        batch.set(doc(billsCol, newDateKey), billPatch, { merge: true });
      } else {
        const oldBillRollback =
          oldType === "in"
            ? {
                inCount: increment(-oldQty),
                inAmount: increment(-oldAmount),
                moveCount: increment(-1),
                updatedAt: serverTimestamp(),
              }
            : {
                outCount: increment(-oldQty),
                outAmount: increment(-oldAmount),
                moveCount: increment(-1),
                updatedAt: serverTimestamp(),
              };

        const newBillApply =
          editLogType === "in"
            ? {
                dateKey: newDateKey,
                inCount: increment(newQty),
                inAmount: increment(roundedNewAmt),
                moveCount: increment(1),
                updatedAt: serverTimestamp(),
              }
            : {
                dateKey: newDateKey,
                outCount: increment(newQty),
                outAmount: increment(roundedNewAmt),
                moveCount: increment(1),
                updatedAt: serverTimestamp(),
              };

        batch.set(doc(billsCol, oldDateKey), oldBillRollback, { merge: true });
        batch.set(doc(billsCol, newDateKey), newBillApply, { merge: true });
      }

      await batch.commit();
      setEditingLog(null);
      showTip(`Record corrected — stock and bills recalculated automatically (${editingLog.productName})`);
    } catch (err) {
      console.error(err);
      showTip("Failed to update the record — please try again later");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevertAndDeleteLog = async (targetLog) => {
    if (!targetLog) return;

    const oldQty = Number(targetLog.quantity || 0);
    const oldAmount = Number(targetLog.amount || 0);
    const oldType = targetLog.type === "in" ? "in" : "out";
    const linkedProduct = targetLog.productId
      ? products.find((p) => p.id === targetLog.productId)
      : null;

    const revertStockDelta = oldType === "in" ? -oldQty : oldQty;

    if (linkedProduct && Number(linkedProduct.stock || 0) + revertStockDelta < 0) {
      showTip("Not enough remaining stock to undo this stock-in record");
      return;
    }

    setSubmitting(true);
    try {
      const batch = writeBatch(db);

      batch.delete(doc(logsCol, targetLog.id));

      if (linkedProduct && revertStockDelta !== 0) {
        batch.update(doc(productsCol, linkedProduct.id), {
          stock: increment(revertStockDelta),
          updatedAt: serverTimestamp(),
        });
      }

      const billDateKey = targetLog.dateKey || getLocalDateKey();
      const billRollback =
        oldType === "in"
          ? {
              inCount: increment(-oldQty),
              inAmount: increment(-oldAmount),
              moveCount: increment(-1),
              updatedAt: serverTimestamp(),
            }
          : {
              outCount: increment(-oldQty),
              outAmount: increment(-oldAmount),
              moveCount: increment(-1),
              updatedAt: serverTimestamp(),
            };

      batch.set(doc(billsCol, billDateKey), billRollback, { merge: true });

      await batch.commit();
      setEditingLog(null);
      setConfirmDeleteLog(false);
      showTip(`Record undone — stock and bills have been restored automatically`);
    } catch (err) {
      console.error(err);
      showTip("Undo failed — please try again later");
    } finally {
      setSubmitting(false);
    }
  };

  // =========================================================
  // Add product & confirm per-product stock move
  // =========================================================
  const handleAddProduct = async (e) => {
    e.preventDefault();
    const cleanName = name.trim();
    const initStock = Number(stock);
    const threshold = Number(minStock);
    const parsedCost = costPrice.trim() === "" ? null : Number(costPrice);
    const parsedSell = sellPrice.trim() === "" ? null : Number(sellPrice);

    if (!cleanName || stock.trim() === "" || Number.isNaN(initStock) || initStock < 0) {
      showTip("Please enter a product name and a valid initial stock (>= 0)");
      return;
    }
    if (parsedCost !== null && (Number.isNaN(parsedCost) || parsedCost < 0)) {
      showTip("Cost price must be a number greater than or equal to 0");
      return;
    }
    if (parsedSell !== null && (Number.isNaN(parsedSell) || parsedSell < 0)) {
      showTip("Selling price must be a number greater than or equal to 0");
      return;
    }

    setSubmitting(true);
    try {
      const targetDateKey = addDate || getLocalDateKey();
      const batch = writeBatch(db);

      const newProductRef = doc(productsCol);
      batch.set(newProductRef, {
        name: cleanName,
        imageUrl: image || null,
        category,
        stock: initStock,
        minStock: Number.isNaN(threshold) || threshold < 0 ? 5 : threshold,
        costPrice: parsedCost,
        sellPrice: parsedSell,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const initInAmount =
        initStock > 0 && parsedCost !== null ? Number((initStock * parsedCost).toFixed(2)) : 0;

      if (initStock > 0) {
        const newLogRef = doc(logsCol);
        batch.set(newLogRef, {
          productId: newProductRef.id,
          productName: cleanName,
          category,
          type: "in",
          quantity: initStock,
          unitPrice: parsedCost,
          amount: initInAmount > 0 ? initInAmount : null,
          note: "Initial stock-in",
          dateKey: targetDateKey,
          createdAt: serverTimestamp(),
        });
      }

      const billRef = doc(billsCol, targetDateKey);
      batch.set(
        billRef,
        {
          dateKey: targetDateKey,
          inCount: increment(initStock > 0 ? initStock : 0),
          inAmount: increment(initInAmount),
          moveCount: increment(initStock > 0 ? 1 : 0),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();

      setName("");
      setImage("");
      setCategory("Drinks");
      setStock("");
      setMinStock("5");
      setCostPrice("");
      setSellPrice("");
      setAddDate(getLocalDateKey());
      setSelectedCategory("All");
      setTab("stock");
      showTip(`Product added: ${cleanName} (recorded on ${targetDateKey})`);
    } catch (err) {
      console.error(err);
      showTip("Failed to add the product — check your network or Firestore rules");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmStockMove = async (e) => {
    e.preventDefault();
    if (!activeAction) return;

    const { product, type } = activeAction;
    const qty = Number(qtyInput);
    const parsedUnitPrice = unitPriceInput.trim() === "" ? null : Number(unitPriceInput);
    const parsedTotalAmount = totalAmountInput.trim() === "" ? 0 : Number(totalAmountInput);

    if (!Number.isInteger(qty) || qty <= 0) {
      showTip("Quantity must be an integer greater than 0");
      return;
    }
    if (type === "out" && Number(product.stock) < qty) {
      showTip(`Not enough stock! Only ${product.stock} left`);
      return;
    }
    if (parsedUnitPrice !== null && (Number.isNaN(parsedUnitPrice) || parsedUnitPrice < 0)) {
      showTip("Unit price cannot be negative");
      return;
    }
    if (Number.isNaN(parsedTotalAmount) || parsedTotalAmount < 0) {
      showTip("Amount cannot be negative");
      return;
    }

    setSubmitting(true);
    try {
      const now = new Date();
      const targetDateKey = actionDate || getLocalDateKey(now);
      const itemCategory = normalizeCategory(product.category);
      const delta = type === "in" ? qty : -qty;
      const roundedAmount = Number(parsedTotalAmount.toFixed(2));
      const isOut = type === "out";

      // 单品 Stock Out 也生成收据编号
      const receiptNo = isOut ? generateReceiptNo(targetDateKey) : null;
      const buyer = noteInput.trim() || "Walk-in customer";
      const timeStr = targetDateKey === getLocalDateKey(now) ? getTimeString(now) : "Backdated";

      const batch = writeBatch(db);

      const productPatch = {
        stock: increment(delta),
        updatedAt: serverTimestamp(),
      };
      if (parsedUnitPrice !== null) {
        if (type === "in") productPatch.costPrice = parsedUnitPrice;
        if (isOut) productPatch.sellPrice = parsedUnitPrice;
      }
      batch.update(doc(productsCol, product.id), productPatch);

      const newLogRef = doc(logsCol);
      const logPayload = {
        productId: product.id,
        productName: product.name,
        category: itemCategory,
        type,
        quantity: qty,
        unitPrice: parsedUnitPrice,
        amount: totalAmountInput.trim() === "" ? null : roundedAmount,
        note: noteInput.trim() || (type === "in" ? "Stock-in restock" : `Receipt ${receiptNo}`),
        dateKey: targetDateKey,
        createdAt: serverTimestamp(),
      };

      if (isOut) {
        logPayload.receiptNo = receiptNo;
        logPayload.buyerName = buyer;
      }

      batch.set(newLogRef, logPayload);

      const billUpdate =
        type === "in"
          ? {
              dateKey: targetDateKey,
              inCount: increment(qty),
              inAmount: increment(roundedAmount),
              moveCount: increment(1),
              updatedAt: serverTimestamp(),
            }
          : {
              dateKey: targetDateKey,
              outCount: increment(qty),
              outAmount: increment(roundedAmount),
              moveCount: increment(1),
              updatedAt: serverTimestamp(),
            };
      batch.set(doc(billsCol, targetDateKey), billUpdate, { merge: true });

      await batch.commit();

      // Stock Out 完成后直接弹出电子收据
      if (isOut) {
        const effectiveUnitPrice =
          parsedUnitPrice !== null ? parsedUnitPrice : Number((roundedAmount / qty).toFixed(2));
        setActiveReceipt({
          receiptNo,
          dateKey: targetDateKey,
          timeStr,
          buyer,
          items: [
            {
              name: product.name,
              category: itemCategory,
              qty,
              unitPrice: effectiveUnitPrice,
              subtotal: roundedAmount,
            },
          ],
          totalQty: qty,
          totalAmount: roundedAmount,
        });
      }

      setActiveAction(null);
      setQtyInput("1");
      setUnitPriceInput("");
      setTotalAmountInput("");
      setNoteInput("");
      showTip(
        type === "in"
          ? `Stock-in +${qty} recorded (${product.name} · ${targetDateKey})`
          : `Stock-out -${qty} recorded & receipt generated (${product.name})`
      );
    } catch (err) {
      console.error(err);
      showTip("Operation failed — please try again later");
    } finally {
      setSubmitting(false);
    }
  };

  // One-tap low-stock restock list copy
  const handleCopyRestockList = async () => {
    const lowItems = products.filter((p) => Number(p.stock) <= (p.minStock ?? 5));
    if (lowItems.length === 0) {
      showTip("All products are well stocked — no restock needed");
      return;
    }

    const lines = lowItems.map((p, idx) => {
      const curr = Math.max(0, Number(p.stock) || 0);
      const min = Number(p.minStock ?? 5);
      const suggested = Math.max(1, min * 2 - curr);
      const status = curr === 0 ? "sold out" : `${curr} left`;
      return `${idx + 1}. ${p.name} [${normalizeCategory(p.category)}] (${status}) → restock ${suggested} pcs`;
    });

    const text = `🧁 Restock List (${getLocalDateKey()})\n${lines.join("\n")}`;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showTip(`Copied ${lowItems.length} restock items — paste them into WeChat/WhatsApp`);
      } else {
        showTip("This browser does not support automatic copying");
      }
    } catch {
      showTip("Copy failed — please check clipboard permissions");
    }
  };

  // Summary metrics
  const inStockProductsCount = products.filter((p) => Number(p.stock) > 0).length;
  const totalStockUnits = products.reduce(
    (sum, p) => sum + Math.max(0, Number(p.stock) || 0),
    0
  );
  const lowStockCount = products.filter((p) => Number(p.stock) <= (p.minStock ?? 5)).length;
  const totalInventoryCostValue = products.reduce((sum, p) => {
    const qty = Math.max(0, Number(p.stock) || 0);
    const cost = p.costPrice != null ? Number(p.costPrice) : 0;
    return sum + qty * (Number.isNaN(cost) ? 0 : cost);
  }, 0);

  const categoryCounts = {
    All: products.length,
    Snacks: products.filter((p) => normalizeCategory(p.category) === "Snacks").length,
    Drinks: products.filter((p) => normalizeCategory(p.category) === "Drinks").length,
    Supplies: products.filter((p) => normalizeCategory(p.category) === "Supplies").length,
    Others: products.filter((p) => !CATEGORIES.slice(0, 3).includes(normalizeCategory(p.category))).length,
  };

  const filteredProducts = products
    .filter((p) => {
      const matchName = (p.name || "").toLowerCase().includes(search.trim().toLowerCase());
      const matchCategory =
        selectedCategory === "All" ? true : normalizeCategory(p.category) === selectedCategory;
      const matchLow = onlyLowStock ? Number(p.stock) <= (p.minStock ?? 5) : true;
      return matchName && matchCategory && matchLow;
    })
    .sort((a, b) => {
      if (sortBy === "lowFirst") {
        return Number(a.stock || 0) - Number(b.stock || 0);
      }
      if (sortBy === "highMargin") {
        const marginA =
          a.sellPrice != null && a.costPrice != null
            ? Number(a.sellPrice) - Number(a.costPrice)
            : -Infinity;
        const marginB =
          b.sellPrice != null && b.costPrice != null
            ? Number(b.sellPrice) - Number(b.costPrice)
            : -Infinity;
        return marginB - marginA;
      }
      return 0;
    });

  const filteredLogs = logs.filter((log) =>
    logTypeFilter === "all" ? true : log.type === logTypeFilter
  );

  const todayKey = getLocalDateKey();
  const yesterdayKey = getOffsetDateKey(-1);
  const todayBill = bills.find((b) => b.id === todayKey || b.dateKey === todayKey);
  const todayOutAmount = Number(todayBill?.outAmount || 0);
  const todayInAmount = Number(todayBill?.inAmount || 0);

  // =========================================================
  // 7-day sales & purchase trend aggregation
  // =========================================================
  const billMap = new Map(bills.map((b) => [b.dateKey || b.id, b]));
  const last7Keys = getLastNDaysKeys(7);
  const trend7Days = last7Keys.map((dk) => {
    const found = billMap.get(dk);
    const outAmt = Number(found?.outAmount || 0);
    const inAmt = Number(found?.inAmount || 0);
    return {
      dateKey: dk,
      shortLabel: dk.slice(5),
      outAmt,
      inAmt,
      netAmt: outAmt - inAmt,
    };
  });

  const maxTrendVal = Math.max(10, ...trend7Days.map((d) => Math.max(d.outAmt, d.inAmt)));
  const week7OutTotal = trend7Days.reduce((s, d) => s + d.outAmt, 0);
  const week7InTotal = trend7Days.reduce((s, d) => s + d.inAmt, 0);
  const week7NetTotal = week7OutTotal - week7InTotal;

  const activeTrendDay =
    trend7Days.find((d) => d.dateKey === selectedTrendDate) ||
    trend7Days[trend7Days.length - 1];

  // Best-seller & top-profit leaderboard calculations
  const productMap = new Map(products.map((p) => [p.id, p]));
  const salesStatsMap = new Map();

  logs.forEach((log) => {
    if (log.type !== "out") return;
    if (rankScope === "today" && log.dateKey !== todayKey) return;

    const key = log.productId || log.productName || "unknown";
    const matchedProd = log.productId ? productMap.get(log.productId) : null;
    const qty = Number(log.quantity || 0);
    const revenue =
      log.amount != null
        ? Number(log.amount)
        : log.unitPrice != null
        ? qty * Number(log.unitPrice)
        : 0;
    const unitCost = matchedProd?.costPrice != null ? Number(matchedProd.costPrice) : 0;
    const estProfit = revenue - qty * (Number.isNaN(unitCost) ? 0 : unitCost);

    const prev = salesStatsMap.get(key) || {
      key,
      name: matchedProd?.name || log.productName || "Unnamed product",
      category: normalizeCategory(matchedProd?.category || log.category),
      currentStock: matchedProd ? Number(matchedProd.stock || 0) : null,
      totalQty: 0,
      totalRevenue: 0,
      totalProfit: 0,
      orderCount: 0,
    };

    prev.totalQty += qty;
    prev.totalRevenue += revenue;
    prev.totalProfit += estProfit;
    prev.orderCount += 1;
    salesStatsMap.set(key, prev);
  });

  const rankedItems = Array.from(salesStatsMap.values())
    .sort((a, b) =>
      rankMetric === "qty" ? b.totalQty - a.totalQty : b.totalProfit - a.totalProfit
    )
    .slice(0, 5);

  const topRankValue =
    rankedItems.length > 0
      ? Math.max(1, rankMetric === "qty" ? rankedItems[0].totalQty : rankedItems[0].totalProfit)
      : 1;

  const allTimeSoldIds = new Set(
    logs.filter((l) => l.type === "out" && l.productId).map((l) => l.productId)
  );
  const zeroSalesProducts = products.filter(
    (p) => Number(p.stock || 0) > 0 && !allTimeSoldIds.has(p.id)
  );

  // Modal previews
  const activeQtyNum = Number(qtyInput);
  const validQtyNum = Number.isInteger(activeQtyNum) && activeQtyNum > 0 ? activeQtyNum : 0;
  const afterStockPreview = activeAction
    ? activeAction.type === "in"
      ? Number(activeAction.product.stock || 0) + validQtyNum
      : Math.max(0, Number(activeAction.product.stock || 0) - validQtyNum)
    : 0;

  const estimatedProfit =
    activeAction?.type === "out" &&
    activeAction.product.costPrice != null &&
    unitPriceInput.trim() !== "" &&
    !Number.isNaN(Number(unitPriceInput)) &&
    validQtyNum > 0
      ? (Number(unitPriceInput) - Number(activeAction.product.costPrice)) * validQtyNum
      : null;

  const navItems = [
    { key: "stock", icon: "🧺", label: "Stock" },
    { key: "add", icon: "✨", label: "Add" },
    { key: "bills", icon: "🧾", label: "Bills" },
    { key: "logs", icon: "📝", label: "Logs" },
  ];

  return (
    <div className="pastel-shell">
      <div className="bg-blob bg-blob-1" aria-hidden="true" />
      <div className="bg-blob bg-blob-2" aria-hidden="true" />
      <div className="bg-blob bg-blob-3" aria-hidden="true" />

      <div className="app-container">
        {/* Cream-style top brand bar */}
        <header className="cute-header">
          <div className="brand-wrap">
            <div className="brand-mascot" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
                <path
                  d="M5 14C5 10.6863 7.68629 8 11 8H21C24.3137 8 27 10.6863 27 14V15H5V14Z"
                  fill="#FF8FB1"
                />
                <rect
                  x="7"
                  y="15"
                  width="18"
                  height="11"
                  rx="3.5"
                  fill="#FFFDF9"
                  stroke="#D94F78"
                  strokeWidth="2"
                />
                <path d="M12 20H20" stroke="#57C99F" strokeWidth="2.4" strokeLinecap="round" />
                <circle cx="16" cy="6" r="2.5" fill="#FFD166" />
              </svg>
            </div>
            <div>
              <div className="brand-title-row">
                <h1 className="brand-title">Stock Ledger</h1>
                <span className="live-sync-pill">
                  <span className="live-dot" />
                  Live cloud sync
                </span>
              </div>
              <p className="brand-subtitle">Pastel bookkeeping · Batch checkout with receipts</p>
            </div>
          </div>

          <div className="header-right-tools">
            <nav className="desktop-nav" aria-label="Primary desktop navigation">
              {navItems.map((n) => (
                <button
                  key={n.key}
                  type="button"
                  onClick={() => setTab(n.key)}
                  className={`desktop-nav-btn ${tab === n.key ? "is-active" : ""}`}
                >
                  <span>{n.icon}</span>
                  <span>{n.label}</span>
                </button>
              ))}
            </nav>
            <span className="today-pill">📅 {todayKey}</span>
            <div className="user-session-group">
              <span className="user-pill" title={currentUser.accountName}>
                👤 {currentUser.accountName}
              </span>
              <button type="button" onClick={onLogout} className="logout-pill-btn">
                Log out
              </button>
            </div>
          </div>
        </header>

        {/* Toast notification */}
        {message && (
          <div className="toast-banner" role="status">
            <span>🍓</span>
            <span>{message}</span>
          </div>
        )}

        {/* Macaron summary dashboard */}
        <section className="summary-grid" aria-label="Stock and today's summary">
          <div className="summary-card summary-card--lemon">
            <div className="summary-label">🧺 In-stock products</div>
            <div className="summary-value">{inStockProductsCount}</div>
            <div className="summary-sub">
              {totalStockUnits} units / {products.length} products
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setTab("stock");
              setOnlyLowStock((prev) => !prev);
            }}
            className={`summary-card summary-card--peach clickable ${
              onlyLowStock ? "is-active" : ""
            }`}
          >
            <div className="summary-label">🔔 Running low</div>
            <div className="summary-value">{lowStockCount}</div>
            <div className="summary-sub">
              {onlyLowStock ? "Low-stock filter is on" : "Tap to filter low / sold out"}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTab("bills")}
            className="summary-card summary-card--mint clickable"
          >
            <div className="summary-label">💰 Today's Sales (Revenue)</div>
            <div className="summary-value">RM {formatMoney(todayOutAmount)}</div>
            <div className="summary-sub">
              📥 Restock spent: RM {formatMoney(todayInAmount)} · View bills ›
            </div>
          </button>

          <div className="summary-card summary-card--lavender">
            <div className="summary-label">🏷️ Inventory cost value</div>
            <div className="summary-value">{formatMoney(totalInventoryCostValue)}</div>
            <div className="summary-sub">Estimated from current stock × cost price</div>
          </div>
        </section>

        {/* Tab 1: stock list */}
        {tab === "stock" && (
          <div>
            {lowStockCount > 0 && (
              <div className="restock-banner">
                <span className="restock-banner-text">
                  🍮 <strong>{lowStockCount}</strong> products are running low or sold out
                </span>
                <button
                  type="button"
                  onClick={handleCopyRestockList}
                  className="restock-copy-btn"
                >
                  📋 Copy restock list
                </button>
              </div>
            )}

            <div className="toolbar-wrap">
              <div className="search-row">
                <div className="search-input-wrap">
                  <span className="search-icon" aria-hidden="true">
                    🔍
                  </span>
                  <input
                    type="text"
                    placeholder="Search product names..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="cute-input cute-input--search"
                  />
                </div>

                <select
                  aria-label="Sort order"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="sort-select"
                >
                  <option value="newest">Newest first</option>
                  <option value="lowFirst">Lowest stock first</option>
                  <option value="highMargin">Highest unit margin</option>
                </select>

                {onlyLowStock && (
                  <button
                    type="button"
                    onClick={() => setOnlyLowStock(false)}
                    className="filter-reset-btn"
                  >
                    Show all
                  </button>
                )}
              </div>

              <div className="category-pills" role="tablist" aria-label="Shelf category filter">
                {["All", ...CATEGORIES].map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      data-cat={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`cat-pill ${active ? "is-active" : ""}`}
                    >
                      <span>{getCategoryEmoji(cat)}</span>
                      <span>{CATEGORY_META[cat].label}</span>
                      <span className="cat-pill-count">{categoryCounts[cat] ?? 0}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="empty-card">
                <div className="empty-emoji">🫧</div>
                <div className="empty-title">No products match the current filters</div>
                <div className="empty-desc">
                  Try switching category pills, clearing the search, or adding a product from the
                  Add tab.
                </div>
              </div>
            ) : (
              <div className="product-grid">
                {filteredProducts.map((item) => {
                  const currentStock = Number(item.stock) || 0;
                  const threshold = Number(item.minStock ?? 5);
                  const isLow = currentStock <= threshold;
                  const itemCat = normalizeCategory(item.category);
                  const targetFull = Math.max(threshold * 2, 10);
                  const fillPercent = Math.min(100, Math.round((currentStock / targetFull) * 100));
                  const unitMargin =
                    item.sellPrice != null && item.costPrice != null
                      ? Number(item.sellPrice) - Number(item.costPrice)
                      : null;
                  const inCartItem = cart.find((c) => c.productId === item.id);

                  return (
                    <article
                      key={item.id}
                      className={`product-card ${isLow ? "product-card--low" : ""}`}
                    >
                      <div className={`product-media product-media--${itemCat}`}>
                        {item.imageUrl ? (
                          <img src={item.imageUrl} alt={item.name} loading="lazy" />
                        ) : (
                          <div className="product-media-ph">{getCategoryEmoji(itemCat)}</div>
                        )}
                        {isLow && (
                          <span className="media-flag">
                            {currentStock === 0 ? "Sold out" : "Low stock"}
                          </span>
                        )}
                      </div>

                      <div className="product-info">
                        <div className="product-card-top">
                          <div className="product-title-area">
                            <div className="product-name-row">
                              <span className="product-name">{item.name}</span>
                              <span className={`badge-pill badge-cat--${itemCat}`}>
                                {getCategoryEmoji(itemCat)} {CATEGORY_META[itemCat].label}
                              </span>
                              {isLow && (
                                <span
                                  className={`badge-pill ${
                                    currentStock === 0 ? "badge-status--out" : "badge-status--low"
                                  }`}
                                >
                                  {currentStock === 0 ? "Sold out" : "Low stock"}
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="icon-edit-btn"
                            title="Edit or delete product"
                            aria-label={`Edit ${item.name}`}
                          >
                            ✎
                          </button>
                        </div>

                        <div
                          className={`stock-meter-wrap ${
                            currentStock === 0 ? "stock-meter-wrap--empty" : ""
                          }`}
                        >
                          <div className="stock-meter-top">
                            <span>
                              In stock <strong>{currentStock}</strong> units
                            </span>
                            <span>Alert at {threshold}</span>
                          </div>
                          <div className="stock-bar-track">
                            <div
                              className={`stock-bar-fill ${
                                currentStock === 0
                                  ? "stock-bar-fill--out"
                                  : isLow
                                  ? "stock-bar-fill--low"
                                  : ""
                              }`}
                              style={{
                                width: `${currentStock === 0 ? 100 : Math.max(8, fillPercent)}%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="price-tags-row">
                          <span className="price-tag price-tag--in">
                            Cost {item.costPrice != null ? formatMoney(item.costPrice) : "-"}
                          </span>
                          <span className="price-tag price-tag--out">
                            Price {item.sellPrice != null ? formatMoney(item.sellPrice) : "-"}
                          </span>
                          {unitMargin !== null && (
                            <span className="price-tag price-tag--margin">
                              Margin{" "}
                              {unitMargin >= 0
                                ? `+${formatMoney(unitMargin)}`
                                : formatMoney(unitMargin)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="product-actions-row--3">
                        <button
                          type="button"
                          onClick={() => openStockModal(item, "in")}
                          className="action-pill-btn action-pill-btn--in"
                        >
                          <span>📥</span>
                          <span>+ Stock In</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openStockModal(item, "out")}
                          disabled={currentStock <= 0}
                          className="action-pill-btn action-pill-btn--out"
                        >
                          <span>📤</span>
                          <span>- Stock Out</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddToCart(item)}
                          disabled={currentStock <= 0}
                          className={`cart-add-btn ${inCartItem ? "in-cart" : ""}`}
                          title="Add to bag for batch checkout with receipt"
                        >
                          <span>🛒</span>
                          <span>{inCartItem ? `${inCartItem.qty} in bag` : "Add to Bag"}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: add new product (custom stock-in date supported) */}
        {tab === "add" && (
          <form onSubmit={handleAddProduct} className="form-card">
            <h2 className="section-heading">✨ Add New Product</h2>

            <div className="field-group">
              <label className="field-label" htmlFor="add-name">
                Product name *
              </label>
              <input
                id="add-name"
                type="text"
                placeholder="e.g. Milo 1kg / Strawberry Milk"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="field-group">
              <span className="field-label">Product photo (optional)</span>
              <PhotoPicker value={image} emoji={getCategoryEmoji(category)} onChange={setImage} />
            </div>

            <div className="field-group">
              <span className="field-label">Category shelf (tap a pill)</span>
              <div className="category-pills">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    data-cat={cat}
                    onClick={() => setCategory(cat)}
                    className={`cat-pill ${category === cat ? "is-active" : ""}`}
                  >
                    <span>{getCategoryEmoji(cat)}</span>
                    <span>{CATEGORY_META[cat].label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row-2">
              <div className="field-group">
                <label className="field-label" htmlFor="add-stock">
                  Initial stock *
                </label>
                <input
                  id="add-stock"
                  type="number"
                  min="0"
                  placeholder="Quantity"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="add-min">
                  Low-stock alert level
                </label>
                <input
                  id="add-min"
                  type="number"
                  min="0"
                  placeholder="Default 5"
                  value={minStock}
                  onChange={(e) => setMinStock(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="add-date">
                📅 Stock-in date (defaults to today; you can backdate)
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  id="add-date"
                  type="date"
                  value={addDate}
                  onChange={(e) => setAddDate(e.target.value)}
                  className="cute-input cute-input--box"
                />
                <button
                  type="button"
                  onClick={() => setAddDate(todayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setAddDate(yesterdayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  Yesterday
                </button>
              </div>
            </div>

            <div className="dual-price-box">
              <div className="dual-price-title">🏷️ Preset cost / selling price (optional)</div>
              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="add-cost">
                    Cost price
                  </label>
                  <input
                    id="add-cost"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="e.g. 10.50"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="cute-input cute-input--box"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="add-sell">
                    Selling price
                  </label>
                  <input
                    id="add-sell"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="e.g. 15.00"
                    value={sellPrice}
                    onChange={(e) => setSellPrice(e.target.value)}
                    className="cute-input cute-input--box"
                  />
                </div>
              </div>
            </div>

            <button type="submit" disabled={submitting} className="primary-cute-btn">
              {submitting ? "Saving..." : "🍓 Save product to warehouse"}
            </button>
          </form>
        )}

        {/* Tab 3: 7-day trend chart + leaderboard + daily bills */}
        {tab === "bills" && (
          <div>
            {/* 📊 7-day sales & purchase trend chart */}
            <section className="trend-section" aria-label="7-day sales and purchase trend">
              <div className="trend-header">
                <div className="trend-title-wrap">
                  <h2 className="trend-title">📊 7-Day Sales & Purchases Trend</h2>
                  <span className="trend-subtitle">
                    Tap any bar to see that day's breakdown (backdated entries aggregate automatically)
                  </span>
                </div>
              </div>

              <div className="trend-kpis">
                <div className="trend-kpi-box">
                  <div className="trend-kpi-label">7-day sales</div>
                  <div className="trend-kpi-val trend-kpi-val--out">
                    +{formatMoney(week7OutTotal)}
                  </div>
                </div>
                <div className="trend-kpi-box">
                  <div className="trend-kpi-label">7-day purchases</div>
                  <div className="trend-kpi-val trend-kpi-val--in">
                    -{formatMoney(week7InTotal)}
                  </div>
                </div>
                <div className="trend-kpi-box">
                  <div className="trend-kpi-label">7-day net</div>
                  <div
                    className={`trend-kpi-val ${
                      week7NetTotal >= 0 ? "trend-kpi-val--out" : "trend-kpi-val--in"
                    }`}
                  >
                    {week7NetTotal >= 0
                      ? `+${formatMoney(week7NetTotal)}`
                      : formatMoney(week7NetTotal)}
                  </div>
                </div>
              </div>

              <div className="trend-legend">
                <span className="legend-item">
                  <span className="legend-dot legend-dot--out" />
                  Sales revenue
                </span>
                <span className="legend-item">
                  <span className="legend-dot legend-dot--in" />
                  Purchase cost
                </span>
              </div>

              <div className="trend-chart-grid">
                {trend7Days.map((day) => {
                  const outHeight =
                    day.outAmt > 0
                      ? Math.max(10, Math.round((day.outAmt / maxTrendVal) * 86))
                      : 4;
                  const inHeight =
                    day.inAmt > 0
                      ? Math.max(10, Math.round((day.inAmt / maxTrendVal) * 86))
                      : 4;
                  const isToday = day.dateKey === todayKey;
                  const isSelected = activeTrendDay?.dateKey === day.dateKey;

                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      onClick={() => setSelectedTrendDate(day.dateKey)}
                      className={`trend-day-col ${isSelected ? "is-selected" : ""}`}
                    >
                      <div className="trend-bars-stage">
                        <div
                          className="trend-bar trend-bar--out"
                          style={{ height: `${outHeight}px` }}
                          title={`Sales: ${formatMoney(day.outAmt)}`}
                        />
                        <div
                          className="trend-bar trend-bar--in"
                          style={{ height: `${inHeight}px` }}
                          title={`Purchases: ${formatMoney(day.inAmt)}`}
                        />
                      </div>
                      <span className={`trend-day-label ${isToday ? "is-today" : ""}`}>
                        {isToday ? "Today" : day.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeTrendDay && (
                <div className="trend-selected-detail">
                  <span>
                    📅 <strong>{activeTrendDay.dateKey}</strong>
                  </span>
                  <span>
                    Sales{" "}
                    <strong style={{ color: "var(--macaron-peach-deep)" }}>
                      +{formatMoney(activeTrendDay.outAmt)}
                    </strong>{" "}
                    · Purchases{" "}
                    <strong style={{ color: "var(--macaron-mint-deep)" }}>
                      -{formatMoney(activeTrendDay.inAmt)}
                    </strong>{" "}
                    · Net{" "}
                    <strong>
                      {activeTrendDay.netAmt >= 0
                        ? `+${formatMoney(activeTrendDay.netAmt)}`
                        : formatMoney(activeTrendDay.netAmt)}
                    </strong>
                  </span>
                </div>
              )}
            </section>

            {/* 🏆 Best-seller & top-profit leaderboard */}
            <section className="ranking-section" aria-label="Best-seller leaderboard">
              <div className="ranking-header">
                <div className="ranking-title-group">
                  <h2 className="ranking-title">
                    {rankMetric === "qty" ? "🏆 Best Sellers" : "💎 Top Profit Makers"}
                  </h2>
                </div>

                <div className="ranking-controls">
                  <div className="rank-tab-group">
                    <button
                      type="button"
                      onClick={() => setRankMetric("qty")}
                      className={`rank-tab-btn ${rankMetric === "qty" ? "is-active" : ""}`}
                    >
                      🔥 By units sold
                    </button>
                    <button
                      type="button"
                      onClick={() => setRankMetric("profit")}
                      className={`rank-tab-btn ${
                        rankMetric === "profit" ? "is-active is-profit" : ""
                      }`}
                    >
                      💰 By profit
                    </button>
                  </div>

                  <div className="rank-tab-group">
                    <button
                      type="button"
                      onClick={() => setRankScope("all")}
                      className={`rank-tab-btn ${rankScope === "all" ? "is-active" : ""}`}
                    >
                      All time
                    </button>
                    <button
                      type="button"
                      onClick={() => setRankScope("today")}
                      className={`rank-tab-btn ${rankScope === "today" ? "is-active" : ""}`}
                    >
                      Today
                    </button>
                  </div>
                </div>
              </div>

              {rankedItems.length === 0 ? (
                <div className="empty-desc" style={{ padding: "12px 4px", textAlign: "center" }}>
                  {rankScope === "today"
                    ? "No sales recorded today yet — complete a sale to hit the leaderboard!"
                    : "No sales data yet — record a stock-out and the leaderboard builds itself!"}
                </div>
              ) : (
                <div className="ranking-list">
                  {rankedItems.map((item, idx) => {
                    const rankNo = idx + 1;
                    const primaryVal =
                      rankMetric === "qty" ? item.totalQty : Math.max(0, item.totalProfit);
                    const barWidth = Math.max(8, Math.round((primaryVal / topRankValue) * 100));

                    return (
                      <div
                        key={item.key}
                        className={`rank-item ${rankNo === 1 ? "rank-item--top1" : ""}`}
                      >
                        <div className="rank-item-top">
                          <div className="rank-item-left">
                            <span
                              className={`rank-medal ${
                                rankNo <= 3 ? `rank-medal--${rankNo}` : ""
                              }`}
                            >
                              {rankNo === 1 ? "👑" : rankNo}
                            </span>
                            <span className="rank-item-name">{item.name}</span>
                            <span className={`badge-pill badge-cat--${item.category}`}>
                              {getCategoryEmoji(item.category)} {CATEGORY_META[item.category].label}
                            </span>
                          </div>

                          <span
                            className={`rank-item-stat ${
                              rankMetric === "profit" ? "rank-item-stat--profit" : ""
                            }`}
                          >
                            {rankMetric === "qty"
                              ? `Sold ${item.totalQty} units`
                              : `Profit ${item.totalProfit >= 0 ? "+" : ""}${formatMoney(
                                  item.totalProfit
                                )}`}
                          </span>
                        </div>

                        <div className="rank-bar-track">
                          <div
                            className={`rank-bar-fill ${
                              rankMetric === "profit" ? "rank-bar-fill--profit" : ""
                            }`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>

                        <div className="rank-item-sub">
                          <span>
                            {item.orderCount} orders · Revenue {formatMoney(item.totalRevenue)}
                          </span>
                          <span>
                            {item.currentStock !== null
                              ? `${item.currentStock} units in stock`
                              : "Archived product"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {zeroSalesProducts.length > 0 && (
                <div className="slow-moving-tip">
                  ❄️ Slow movers: <strong>{zeroSalesProducts.length}</strong> in-stock product(s)
                  have never sold (e.g.{" "}
                  {zeroSalesProducts
                    .slice(0, 2)
                    .map((p) => p.name)
                    .join(", ")}
                  {zeroSalesProducts.length > 2 ? ", etc." : ""}) — consider better placement or a
                  promotion.
                </div>
              )}
            </section>

            {/* Daily bill cards */}
            <div className="bills-grid">
              {bills.length === 0 ? (
                <div className="empty-card" style={{ gridColumn: "1 / -1" }}>
                  <div className="empty-emoji">🧾</div>
                  <div className="empty-title">No daily bills yet</div>
                  <div className="empty-desc">
                    Stock-ins and stock-outs are aggregated onto their date's bill automatically.
                  </div>
                </div>
              ) : (
                bills.map((bill) => {
                  const dateLabel = bill.dateKey || bill.id;
                  const inAmt = Number(bill.inAmount || 0);
                  const outAmt = Number(bill.outAmount || 0);
                  const inQty = Number(bill.inCount || 0);
                  const outQty = Number(bill.outCount || 0);
                  const moves = Number(bill.moveCount || 0);
                  const netCashflow = outAmt - inAmt;
                  const totalFlow = outAmt + inAmt;
                  const outPercent = totalFlow > 0 ? Math.round((outAmt / totalFlow) * 100) : 50;
                  const isToday = dateLabel === todayKey;
                  const isExpanded = expandedBillId === bill.id;
                  const dayLogs = isExpanded
                    ? logs.filter((l) => l.dateKey === dateLabel)
                    : [];

                  return (
                    <article
                      key={bill.id}
                      className={`bill-card ${isToday ? "bill-card--today" : ""}`}
                    >
                      <div className="bill-header">
                        <div className="bill-date">
                          <span>📅 {dateLabel}</span>
                          {isToday && <span className="today-badge">Today</span>}
                        </div>
                        <span className="bill-moves-pill">{moves} moves</span>
                      </div>

                      <div className="bill-metrics">
                        <div className="bill-metric-box bill-metric-box--out">
                          <div>📤 Sold {outQty} units</div>
                          <div className="bill-metric-amt">+{formatMoney(outAmt)}</div>
                        </div>
                        <div className="bill-metric-box bill-metric-box--in">
                          <div>📥 Purchased {inQty} units</div>
                          <div className="bill-metric-amt">-{formatMoney(inAmt)}</div>
                        </div>
                      </div>

                      {totalFlow > 0 && (
                        <div className="ratio-bar" title={`Sales share ${outPercent}%`}>
                          <div className="ratio-bar-out" style={{ width: `${outPercent}%` }} />
                          <div className="ratio-bar-in" style={{ width: `${100 - outPercent}%` }} />
                        </div>
                      )}

                      <div className="bill-footer">
                        <span
                          className={`net-pill ${
                            netCashflow >= 0 ? "net-pill--pos" : "net-pill--neg"
                          }`}
                        >
                          Net{" "}
                          {netCashflow >= 0
                            ? `+${formatMoney(netCashflow)}`
                            : formatMoney(netCashflow)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBillId((prev) => (prev === bill.id ? null : bill.id))
                          }
                          className="bill-expand-btn"
                        >
                          {isExpanded ? "Hide details ▲" : "View day's details ▼"}
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="bill-day-logs">
                          {dayLogs.length === 0 ? (
                            <div className="empty-desc">No records for this day</div>
                          ) : (
                            dayLogs.map((dl) => (
                              <div key={dl.id} className="mini-log-row">
                                <span>
                                  <strong>
                                    {dl.type === "in" ? `+${dl.quantity}` : `-${dl.quantity}`}
                                  </strong>{" "}
                                  {dl.productName}
                                </span>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <span
                                    className={
                                      dl.type === "in"
                                        ? "log-amount-text--in"
                                        : "log-amount-text--out"
                                    }
                                    style={{ fontWeight: 800 }}
                                  >
                                    {dl.amount != null
                                      ? `${dl.type === "in" ? "In" : "Out"} ${formatMoney(dl.amount)}`
                                      : dl.note || "-"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openEditLogModal(dl)}
                                    className="log-mini-btn"
                                    style={{ padding: "2px 8px", fontSize: 11 }}
                                  >
                                    ✎ Edit
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Tab 4: stock in / out transaction logs */}
        {tab === "logs" && (
          <div>
            <div className="log-filter-bar">
              {[
                { key: "all", label: "✨ All records" },
                { key: "in", label: "📥 Stock-in only" },
                { key: "out", label: "📤 Stock-out only" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  data-cat={opt.key === "in" ? "Supplies" : opt.key === "out" ? "Snacks" : "All"}
                  onClick={() => setLogTypeFilter(opt.key)}
                  className={`cat-pill ${logTypeFilter === opt.key ? "is-active" : ""}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {filteredLogs.length === 0 ? (
              <div className="empty-card">
                <div className="empty-emoji">📝</div>
                <div className="empty-title">No stock transactions yet</div>
                <div className="empty-desc">
                  On the Stock tab, tap "+ Stock In", "- Stock Out", or "🛒 Add to Bag" to create
                  records.
                </div>
              </div>
            ) : (
              <div className="card-stack">
                {filteredLogs.map((log) => {
                  const isIn = log.type === "in";
                  return (
                    <article
                      key={log.id}
                      className={`log-card ${isIn ? "log-card--in" : "log-card--out"}`}
                    >
                      <div className="log-top">
                        <div className="log-title-wrap">
                          <span
                            className={`log-type-badge ${
                              isIn ? "log-type-badge--in" : "log-type-badge--out"
                            }`}
                          >
                            {isIn ? `Stock In +${log.quantity}` : `Stock Out -${log.quantity}`}
                          </span>
                          <strong>{log.productName}</strong>
                          {log.category && (
                            <span className={`badge-pill badge-cat--${normalizeCategory(log.category)}`}>
                              {getCategoryEmoji(normalizeCategory(log.category))}{" "}
                              {CATEGORY_META[normalizeCategory(log.category)].label}
                            </span>
                          )}
                        </div>

                        {log.amount != null && Number(log.amount) > 0 && (
                          <span
                            className={`log-amount-text ${
                              isIn ? "log-amount-text--in" : "log-amount-text--out"
                            }`}
                          >
                            {isIn ? `-${formatMoney(log.amount)}` : `+${formatMoney(log.amount)}`}
                          </span>
                        )}
                      </div>

                      <div className="log-sub">
                        <span>📅 {log.dateKey || "-"}</span>
                        {log.unitPrice != null && Number(log.unitPrice) >= 0 && (
                          <span>
                            {isIn ? "Cost price" : "Selling price"} {formatMoney(log.unitPrice)}
                          </span>
                        )}
                        <span>Note: {log.note || "-"}</span>
                      </div>

                      <div className="log-actions-bar">
                        {log.receiptNo && (
                          <button
                            type="button"
                            onClick={() => openReceiptFromLog(log)}
                            className="log-mini-btn"
                          >
                            🧾 View receipt
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditLogModal(log)}
                          className="log-mini-btn"
                        >
                          ✎ Edit record
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating cart checkout bar */}
      {cart.length > 0 && tab === "stock" && (
        <div className="floating-cart-bar">
          <div className="floating-cart-info">
            <span className="floating-cart-badge">🛒 {cartTotalQty} items</span>
            <span className="floating-cart-total">Total {formatMoney(cartTotalAmount)}</span>
          </div>
          <button type="button" onClick={openCartDrawer} className="floating-cart-btn">
            Checkout → receipt
          </button>
        </div>
      )}

      {/* Floating bottom pill navigation (mobile) */}
      <nav className="bottom-nav-wrap" aria-label="Primary navigation">
        <div className="bottom-nav">
          {navItems.map((n) => (
            <button
              key={n.key}
              type="button"
              onClick={() => setTab(n.key)}
              className={`nav-item ${tab === n.key ? "is-active" : ""}`}
            >
              <span className="nav-item-icon">{n.icon}</span>
              <span>{n.label}</span>
            </button>
          ))}
        </div>
      </nav>

      {/* Batch cart checkout drawer (custom date supported) */}
      {cartModalOpen && (
        <div
          className="modal-overlay"
          onClick={() => setCartModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Batch cart checkout"
        >
          <form
            onSubmit={handleCheckoutCart}
            onClick={(e) => e.stopPropagation()}
            className="modal-sheet"
          >
            <div className="sheet-handle" aria-hidden="true" />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 className="section-heading">🛒 Checkout Bag</h3>
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setCartModalOpen(false);
                }}
                className="log-mini-btn log-mini-btn--danger"
              >
                Clear bag
              </button>
            </div>

            <div className="cart-items-list">
              {cart.map((c) => {
                const thumbUrl =
                  c.image || products.find((p) => p.id === c.productId)?.imageUrl || null;
                return (
                  <div key={c.productId} className="cart-row">
                    <div className="cart-row-top">
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={c.name}
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 8,
                              objectFit: "cover",
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <span
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 8,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              background: "rgba(255, 255, 255, 0.7)",
                              fontSize: 16,
                              flexShrink: 0,
                            }}
                          >
                            {getCategoryEmoji(c.category)}
                          </span>
                        )}
                        <span style={{ fontWeight: 800, fontSize: 14 }}>{c.name}</span>
                      </div>
                      <span style={{ fontWeight: 900, color: "var(--macaron-peach-deep)" }}>
                        {formatMoney(c.qty * Number(c.unitPrice || 0))}
                      </span>
                    </div>

                    <div className="cart-row-controls">
                      <div className="mini-stepper">
                        <button
                          type="button"
                          onClick={() => updateCartItemQty(c.productId, -1)}
                          className="mini-step-btn"
                        >
                          −
                        </button>
                        <strong style={{ minWidth: 22, textAlign: "center" }}>{c.qty}</strong>
                        <button
                          type="button"
                          onClick={() => updateCartItemQty(c.productId, 1)}
                          className="mini-step-btn"
                        >
                          +
                        </button>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12 }}>
                        <span style={{ color: "var(--ink-secondary)" }}>Unit price</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={c.unitPrice}
                          onChange={(e) => updateCartItemPrice(c.productId, e.target.value)}
                          className="mini-price-input"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="cart-date">
                📅 Checkout date (defaults to today; backdate if needed)
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  id="cart-date"
                  type="date"
                  value={cartDate}
                  onChange={(e) => setCartDate(e.target.value)}
                  className="cute-input cute-input--box"
                />
                <button
                  type="button"
                  onClick={() => setCartDate(todayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setCartDate(yesterdayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  Yesterday
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="cart-buyer">
                Customer name / table / note (printed on the receipt, optional)
              </label>
              <input
                id="cart-buyer"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Regular customer Amy / Dorm 302"
                className="cute-input cute-input--box"
              />
            </div>

            <div className="receipt-total-box" style={{ marginTop: 0 }}>
              <span className="receipt-total-label">{cartTotalQty} items · Total due</span>
              <span className="receipt-total-val">{formatMoney(cartTotalAmount)}</span>
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setCartModalOpen(false)}
                className="btn-soft-cancel"
              >
                Keep shopping
              </button>
              <button
                type="submit"
                disabled={submitting || cart.length === 0}
                className="btn-confirm-out"
              >
                {submitting ? "Generating receipt..." : "🧾 Confirm sale & print receipt"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Digital receipt modal */}
      {activeReceipt && (
        <div
          className="modal-overlay"
          onClick={() => setActiveReceipt(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Digital receipt"
        >
          <div onClick={(e) => e.stopPropagation()} className="modal-sheet">
            <div className="sheet-handle" aria-hidden="true" />

            <div className="receipt-paper">
              <div className="receipt-brand">
                <div style={{ fontSize: 28 }}>🧁</div>
                <h3 className="receipt-shop-name">Pastel Shop · Receipt</h3>
                <div className="empty-desc">OFFICIAL PASTEL RECEIPT</div>
              </div>

              <div className="receipt-meta">
                <div className="receipt-meta-row">
                  <span>Receipt No.</span>
                  <strong>{activeReceipt.receiptNo}</strong>
                </div>
                <div className="receipt-meta-row">
                  <span>Date</span>
                  <span>
                    {activeReceipt.dateKey} {activeReceipt.timeStr}
                  </span>
                </div>
                <div className="receipt-meta-row">
                  <span>Customer</span>
                  <span>{activeReceipt.buyer}</span>
                </div>
              </div>

              <div className="receipt-table">
                {activeReceipt.items.map((it, index) => (
                  <div key={index} className="receipt-line">
                    <div className="receipt-line-left">
                      <span className="receipt-line-name">
                        {getCategoryEmoji(it.category)} {it.name}
                      </span>
                      <span className="receipt-line-sub">
                        {it.qty} × {formatMoney(it.unitPrice)}
                      </span>
                    </div>
                    <span className="receipt-line-amt">{formatMoney(it.subtotal)}</span>
                  </div>
                ))}
              </div>

              <div className="receipt-total-box">
                <span className="receipt-total-label">
                  Total ({activeReceipt.totalQty} items)
                </span>
                <span className="receipt-total-val">{formatMoney(activeReceipt.totalAmount)}</span>
              </div>

              <div className="receipt-footer-note">
                Stock & the day's bill have been updated · Thank you ✨
              </div>
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="btn-soft-cancel"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleCopyReceiptText}
                className="primary-cute-btn"
                style={{ flex: 1.6 }}
              >
                📋 Copy receipt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Per-product stock in / out pricing panel (custom date supported) */}
      {activeAction && (
        <div
          className="modal-overlay"
          onClick={() => setActiveAction(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Stock move pricing panel"
        >
          <form
            onSubmit={handleConfirmStockMove}
            onClick={(e) => e.stopPropagation()}
            className="modal-sheet"
          >
            <div className="sheet-handle" aria-hidden="true" />

            <div className="mode-switch">
              <button
                type="button"
                onClick={() => switchActionMode("in")}
                className={`mode-switch-btn ${activeAction.type === "in" ? "is-in" : ""}`}
              >
                📥 Stock In · record cost price
              </button>
              <button
                type="button"
                onClick={() => switchActionMode("out")}
                className={`mode-switch-btn ${activeAction.type === "out" ? "is-out" : ""}`}
              >
                📤 Stock Out · record selling price
              </button>
            </div>

            <div className="sheet-product-banner">
              <div className="sheet-product-title">
                <span>
                  {getCategoryEmoji(normalizeCategory(activeAction.product.category))}{" "}
                  {activeAction.product.name}
                </span>
                <span className="stock-chip">
                  Now <strong>{activeAction.product.stock}</strong> → After{" "}
                  <strong>{afterStockPreview}</strong>
                </span>
              </div>
              <div className="sheet-ref-prices">
                <span className="price-tag price-tag--in">
                  Ref. cost{" "}
                  {activeAction.product.costPrice != null
                    ? formatMoney(activeAction.product.costPrice)
                    : "-"}
                </span>
                <span className="price-tag price-tag--out">
                  Ref. price{" "}
                  {activeAction.product.sellPrice != null
                    ? formatMoney(activeAction.product.sellPrice)
                    : "-"}
                </span>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="move-date">
                📅 Entry date (defaults to today; backdate if needed)
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  id="move-date"
                  type="date"
                  value={actionDate}
                  onChange={(e) => setActionDate(e.target.value)}
                  className="cute-input cute-input--box"
                />
                <button
                  type="button"
                  onClick={() => setActionDate(todayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setActionDate(yesterdayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  Yesterday
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="move-qty">
                Quantity
              </label>
              <div className="qty-stepper-row">
                <button
                  type="button"
                  onClick={() => stepQuantity(-1)}
                  className="stepper-btn"
                  aria-label="Decrease quantity"
                >
                  −
                </button>
                <input
                  id="move-qty"
                  type="number"
                  min="1"
                  value={qtyInput}
                  onChange={(e) => updateQuantity(e.target.value)}
                  className="cute-input cute-input--box"
                  style={{ textAlign: "center", fontWeight: 900, fontSize: 16 }}
                />
                <button
                  type="button"
                  onClick={() => stepQuantity(1)}
                  className="stepper-btn"
                  aria-label="Increase quantity"
                >
                  +
                </button>
              </div>
              <div className="quick-chips">
                {QUICK_QTY_CHIPS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => updateQuantity(String(n))}
                    className="quick-chip"
                  >
                    {n} pcs
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`pricing-panel ${
                activeAction.type === "in" ? "pricing-panel--in" : "pricing-panel--out"
              }`}
            >
              <div className="pricing-panel-head">
                <span>
                  {activeAction.type === "in"
                    ? "💚 Cost pricing panel (stock in)"
                    : "🩷 Revenue pricing panel (stock out)"}
                </span>
                <span>
                  {activeAction.type === "in"
                    ? "Updates the cost price"
                    : "Updates the selling price"}
                </span>
              </div>

              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="move-unit-price">
                    {activeAction.type === "in" ? "Unit cost" : "Unit price"}
                  </label>
                  <input
                    id="move-unit-price"
                    type="number"
                    step="0.01"
                    min="0"
                    value={unitPriceInput}
                    onChange={(e) => handleUnitPriceChange(e.target.value)}
                    placeholder="Optional"
                    className="cute-input cute-input--box"
                  />
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="move-total-amount">
                    {activeAction.type === "in" ? "Total cost" : "Total revenue"}
                  </label>
                  <input
                    id="move-total-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={totalAmountInput}
                    onChange={(e) => setTotalAmountInput(e.target.value)}
                    placeholder="Auto or manual"
                    className="cute-input cute-input--box"
                  />
                </div>
              </div>

              <div className="pricing-hint">
                <span>The total is calculated from unit price × quantity</span>
                {estimatedProfit !== null && (
                  <strong>
                    Est. margin: {estimatedProfit >= 0 ? "+" : ""}
                    {formatMoney(estimatedProfit)}
                  </strong>
                )}
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="move-note">
                Note (optional)
              </label>
              <input
                id="move-note"
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="e.g. Sold to Amy / restock"
                className="cute-input cute-input--box"
              />
              <div className="quick-chips">
                {QUICK_NOTES[activeAction.type].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNoteInput(preset)}
                    className="quick-chip"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="btn-soft-cancel"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={activeAction.type === "in" ? "btn-confirm-in" : "btn-confirm-out"}
              >
                {submitting
                  ? "Submitting..."
                  : activeAction.type === "in"
                  ? "Confirm stock in"
                  : "Confirm stock out"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / undo transaction modal */}
      {editingLog && (
        <div
          className="modal-overlay"
          onClick={() => setEditingLog(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Edit stock transaction"
        >
          <form
            onSubmit={handleSaveEditLog}
            onClick={(e) => e.stopPropagation()}
            className="modal-sheet"
          >
            <div className="sheet-handle" aria-hidden="true" />
            <h3 className="section-heading">✎ Edit or Undo Record</h3>

            <div className="sheet-product-banner">
              <div className="sheet-product-title">
                <span>
                  {getCategoryEmoji(normalizeCategory(editingLog.category))}{" "}
                  {editingLog.productName}
                </span>
                <span className="stock-chip">Original date {editingLog.dateKey || "-"}</span>
              </div>
              <div className="empty-desc" style={{ marginTop: 4 }}>
                Original record: {editingLog.type === "in" ? "Stock In +" : "Stock Out -"}
                {editingLog.quantity} units
                {editingLog.amount != null
                  ? ` (amount ${formatMoney(editingLog.amount)})`
                  : ""}
                . Changing the date or quantity recalculates stock and the affected daily bills
                automatically.
              </div>
            </div>

            <div className="mode-switch">
              <button
                type="button"
                onClick={() => setEditLogType("in")}
                className={`mode-switch-btn ${editLogType === "in" ? "is-in" : ""}`}
              >
                📥 Stock In
              </button>
              <button
                type="button"
                onClick={() => setEditLogType("out")}
                className={`mode-switch-btn ${editLogType === "out" ? "is-out" : ""}`}
              >
                📤 Stock Out
              </button>
            </div>

            <div className="field-row-2">
              <div className="field-group">
                <label className="field-label" htmlFor="edit-log-date">
                  📅 Correct date *
                </label>
                <input
                  id="edit-log-date"
                  type="date"
                  value={editLogDate}
                  onChange={(e) => setEditLogDate(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="edit-log-qty">
                  Correct quantity *
                </label>
                <input
                  id="edit-log-qty"
                  type="number"
                  min="1"
                  value={editLogQty}
                  onChange={(e) => updateEditLogQty(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>
            </div>

            <div className="field-row-2">
              <div className="field-group">
                <label className="field-label" htmlFor="edit-log-price">
                  Correct unit price
                </label>
                <input
                  id="edit-log-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={editLogUnitPrice}
                  onChange={(e) => handleEditLogPriceChange(e.target.value)}
                  placeholder="Optional"
                  className="cute-input cute-input--box"
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="edit-log-amt">
                  Correct total amount
                </label>
                <input
                  id="edit-log-amt"
                  type="number"
                  step="0.01"
                  min="0"
                  value={editLogAmount}
                  onChange={(e) => setEditLogAmount(e.target.value)}
                  placeholder="Auto or manual"
                  className="cute-input cute-input--box"
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="edit-log-note">
                Note
              </label>
              <input
                id="edit-log-note"
                type="text"
                value={editLogNote}
                onChange={(e) => setEditLogNote(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="btn-soft-cancel"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="primary-cute-btn"
                style={{ flex: 1.5 }}
              >
                {submitting ? "Reverting & recalculating..." : "Save & recalculate stock / bills"}
              </button>
            </div>

            <div className="danger-zone">
              <span className="empty-desc">
                Got the whole entry wrong? Undo it to delete the record and restore stock
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (!confirmDeleteLog) {
                    setConfirmDeleteLog(true);
                  } else {
                    handleRevertAndDeleteLog(editingLog);
                  }
                }}
                className="btn-soft-danger"
              >
                {confirmDeleteLog ? "Tap again to confirm undo" : "🗑 Undo this record"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit / delete product panel */}
      {editingProduct && (
        <div
          className="modal-overlay"
          onClick={() => setEditingProduct(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Edit product"
        >
          <form
            onSubmit={handleSaveEditProduct}
            onClick={(e) => e.stopPropagation()}
            className="modal-sheet"
          >
            <div className="sheet-handle" aria-hidden="true" />
            <h3 className="section-heading">✎ Edit Product</h3>

            <div className="field-group">
              <label className="field-label" htmlFor="edit-name">
                Product name *
              </label>
              <input
                id="edit-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="field-group">
              <span className="field-label">Product photo (optional)</span>
              <PhotoPicker
                value={editImage}
                emoji={getCategoryEmoji(editCategory)}
                onChange={setEditImage}
              />
            </div>

            <div className="field-group">
              <span className="field-label">Category shelf</span>
              <div className="category-pills">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    data-cat={cat}
                    onClick={() => setEditCategory(cat)}
                    className={`cat-pill ${editCategory === cat ? "is-active" : ""}`}
                  >
                    <span>{getCategoryEmoji(cat)}</span>
                    <span>{CATEGORY_META[cat].label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="edit-min-stock">
                Low-stock alert level
              </label>
              <input
                id="edit-min-stock"
                type="number"
                min="0"
                value={editMinStock}
                onChange={(e) => setEditMinStock(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="dual-price-box">
              <div className="dual-price-title">🏷️ Reference cost / selling price</div>
              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="edit-cost">
                    Cost price
                  </label>
                  <input
                    id="edit-cost"
                    type="number"
                    step="0.01"
                    min="0"
                    value={editCostPrice}
                    onChange={(e) => setEditCostPrice(e.target.value)}
                    placeholder="Optional"
                    className="cute-input cute-input--box"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="edit-sell">
                    Selling price
                  </label>
                  <input
                    id="edit-sell"
                    type="number"
                    step="0.01"
                    min="0"
                    value={editSellPrice}
                    onChange={(e) => setEditSellPrice(e.target.value)}
                    placeholder="Optional"
                    className="cute-input cute-input--box"
                  />
                </div>
              </div>
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="btn-soft-cancel"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="primary-cute-btn"
                style={{ flex: 1.5 }}
              >
                {submitting ? "Saving..." : "Save changes"}
              </button>
            </div>

            <div className="danger-zone">
              <span className="empty-desc">
                Historical records and daily bills are kept after deletion
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={handleDeleteProduct}
                className="btn-soft-danger"
              >
                {confirmDelete ? "Tap again to confirm delete" : "🗑 Delete product"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [authSession, setAuthSession] = useState(() => getStoredSession());

  const handleLogout = () => {
    clearStoredSession();
    setAuthSession(null);
  };

  if (!authSession) {
    return <AuthScreen onLoginSuccess={setAuthSession} />;
  }

  return <InventoryApp currentUser={authSession} onLogout={handleLogout} />;
}