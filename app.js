// Gerekli paketleri import ediyoruz
// Importing necessary packages
require('dotenv').config();  // .env dosyasındaki çevre değişkenlerini yükler
const express = require('express');
const https = require('https'); // HTTPS için eklendi
const http = require('http'); // HTTP için eklendi
const fs = require('fs'); // Dosya sistemi için eklendi
const bodyParser = require('body-parser'); // Body parser middleware'i için eklendi
const path = require('path'); // Dosya yollarını yönetmek için eklendi
const Iyzipay = require('iyzipay'); // Iyzico ödeme entegrasyonu için eklendi
const db = require('./db'); // Veritabanı bağlantısı için db.js dosyasını import ediyoruz
const session = require('express-session'); // Oturum yönetimi için express-session eklendi    
const nodemailer = require('nodemailer'); // E-posta gönderimi için nodemailer eklendi 
const bcrypt = require('bcrypt'); // Şifreleme için bcrypt eklendi 
const crypto = require('crypto'); // Kriptografi işlemleri için eklendi
const { body, validationResult } = require('express-validator'); // Express-validator ile form doğrulama için eklendi
const rateLimit = require('express-rate-limit'); // Rate limiting için eklendi
const axios = require('axios'); // reCAPTCHA doğrulaması için eklendi



// Express uygulamasını başlatıyoruz
// Initializing the Express application
const app = express();
const PORT = 3000;
const ADMIN_PATH = process.env.ADMIN_PATH || '/admin/login';
// --- MIDDLEWARE & CONFIGURATION ---

// Rate limiting (istek sınırlaması) middleware'ini uyguluyoruz
// Applying rate limiting middleware
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 dakika
    max: 1000, // Her 15 dakikada 100 isteğe izin verir
    message: 'Bu IP adresinden çok fazla istek yapıldı, lütfen sonra tekrar deneyin.'  // Aşırı istek yapıldığında verilen mesaj
});
app.use(limiter); 
/**
 * @description Session (oturum) yapılandırmasını ayarlar. Güvenli cookie ayarları, session zaman aşımı ve gizli anahtar gibi seçenekleri içerir.
 * @description Configures the session middleware. Includes options for secure cookies, session timeout, and a secret key.
 */
app.use(session({
    // Öneri: Bu anahtarı .env dosyasında saklayın ve daha karmaşık bir anahtar kullanın.
    // Suggestion: Store this key in a .env file and use a more complex key.
    secret: process.env.SESSION_SECRET || 'b41rPNrrBQEQC3YyIFDBX/WKfzzS9/QHOKXEHiQbZpQ=',
    resave: false,
    saveUninitialized: false, // Gerekli olmayan session'ların oluşturulmasını engeller.
    cookie: {
        // httpOnly: true, // Cookie'nin sadece sunucu tarafından okunabilmesini sağlar, XSS saldırılarını zorlaştırır.
        // secure: process.env.NODE_ENV === 'production', // Sadece HTTPS üzerinden cookie gönderilmesini zorunlu kılar.
        maxAge: 1000 * 60 * 30 // 30 dakikalık zaman aşımı (miliseconds).
    }
}));
/**
 * @description E-posta gönderim ayarlarını içerir.
 * @description Contains email sending configurations, including SMTP host, port, and authentication details.
 */
const mailTransporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: process.env.EMAIL_PORT || 465, // Genellikle 587 (TLS) veya 465 (SSL)
    secure: true, // port 587 için false, 465 için true
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});
/**
 * @description iyzico API istemcisini yapılandırır. API anahtarı, gizli anahtar ve API URI'si gibi bilgileri içerir.
 * @description Configures the iyzico API client. It includes credentials like API key, secret key, and the API URI.
 */
const iyzipay = new Iyzipay({
    apiKey: process.env.IYZICO_API_KEY,
    secretKey: process.env.IYZICO_SECRET_KEY,
    uri: process.env.IYZICO_API_URI
});

/**
 * @description EJS'i view engine (görünüm motoru) olarak ayarlar ve şablonların bulunduğu dizini belirtir.
 * @description Sets EJS as the view engine and specifies the directory where templates are located.
 */
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

/**
 * @description Gelen isteklerin (request) body'sini JSON ve URL-encoded formatlarında ayrıştırmak için middleware'leri kullanır.
 * @description Uses middleware to parse the body of incoming requests in JSON and URL-encoded formats.
 */
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

/**
 * @description 'public' klasöründeki statik dosyaların (CSS, JS, resimler) sunulmasını sağlar.
 * @description Serves static files (CSS, JS, images) from the 'public' directory.
 */
app.use(express.static(path.join(__dirname, 'public')));

// --- KULLANICI & ÖDEME YÖNLENDİRMELERİ / USER & PAYMENT ROUTES ---

/**
 * @description Ana sayfayı render eder.
 * @description Renders the home page.
 */
app.get('/', (req, res) => { res.render('index', { title: 'Ana Sayfa' }); });

/**
 * @description Hizmetler sayfasını render eder.
 * @description Renders the services page.
 */
app.get('/hizmetler', (req, res) => { res.render('hizmetler', { title: 'Hizmetlerimiz' }); });

/**
 * @description Hakkımızda sayfasını render eder.
 * @description Renders the about us page.
 */
app.get('/hakkimizda', (req, res) => { res.render('hakkimizda', { title: 'Hakkımızda' }); });

/**
 * @description Fiyatlandırma sayfasını render eder.
 * @description Renders the pricing page.
 */
app.get('/fiyatlandirma', (req, res) => { res.render('fiyatlandirma', { title: 'Fiyatlandırma' }); });

/**
 * @description İletişim sayfasını render eder. Form gönderimi sonrası durum mesajlarını (başarılı/hatalı) işler.
 * @description Renders the contact page. It handles status messages (success/error) after a form submission.
 */
app.get('/iletisim', (req, res) => {
    const { status } = req.query; // URL'den status parametresini al (örn: ?status=success)
    res.render('iletisim', {
        title: 'İletişim',
        status: status, // status'u EJS şablonuna gönder
        siteKey: process.env.RECAPTCHA_SITE_KEY
    });
});

/**
 * @description İletişim formundan gelen veriyi alır, veritabanına kaydeder ve kullanıcıyı durum bilgisiyle geri yönlendirir.
 * @description Receives data from the contact form, saves it to the database, and redirects the user with a status message.
 */
app.post('/iletisim', async (req, res) => {
    const { kullaniciAdi, kullaniciEmail, kullaniciMesaji, 'g-recaptcha-response': recaptchaToken } = req.body;

    // 1. Adım: reCAPTCHA token var mı?
    if (!recaptchaToken) {
        return res.redirect('/iletisim?status=recaptcha_missing');
    }

    try {
        // 2. Adım: Google'a token'ı göndererek doğrulama yap
        const verifyUrl = `https://www.google.com/recaptcha/api/siteverify?secret=${process.env.RECAPTCHA_SECRET_KEY}&response=${recaptchaToken}`;
        const response = await axios.post(verifyUrl);
        const isHuman = response.data.success;

        // 3. Adım: reCAPTCHA başarısızsa kullanıcıya hata dön
        if (!isHuman) {
            return res.redirect('/iletisim?status=recaptcha_failed');
        }

        // 4. Adım: Mesajı veritabanına kaydet
        const sql = 'INSERT INTO messages (name, email, message) VALUES (?, ?, ?)';
        await db.execute(sql, [kullaniciAdi, kullaniciEmail, kullaniciMesaji]);

        res.redirect('/iletisim?status=success');

    } catch (error) {
        console.error('Mesaj kaydedilirken hata oluştu:', error);
        res.redirect('/iletisim?status=error');
    }
});


/**
 * @description Çerez politikası sayfasını render eder.
 * @description Renders the cookie policy page.
 */
app.get('/cerez-politikasi', (req, res) => { res.render('cerez-politikasi', { title: 'Çerez Politikası' });});

/**
 * @description Gizlilik politikası sayfasını render eder.
 * @description Renders the privacy policy page.
 */
app.get('/gizlilik-politikasi', (req, res) => { res.render('gizlilik-politikasi', { title: 'Gizlilik Politikası' });});

/**
 * @description Kullanım koşulları sayfasını render eder.
 * @description Renders the terms of use page.
 */
app.get('/kullanim-kosullari', (req, res) => {res.render('kullanim-kosullari', { title: 'Kullanım Koşulları' });});

/**
 * @description Ödeme sayfasını (checkout) render eder. URL'den plan ve fiyat bilgilerini alır.
 * @description Renders the checkout page. It gets plan and price information from the URL query.
 */
app.get('/checkout', (req, res) => {
    const { plan, price } = req.query;
    if (!plan || !price) { return res.redirect('/'); }
    res.render('checkout', { title: 'Ödeme', plan: { name: plan, price: price }, siteKey: process.env.RECAPTCHA_SITE_KEY });
});

/**
 * @description Kupon kodunu uygular. Kodu veritabanında kontrol eder, geçerliyse indirimli fiyatı hesaplar ve döndürür.
 * @description Applies a coupon code. It checks the code in the database, and if valid, calculates and returns the discounted price.
 */
app.post('/apply-coupon', async (req, res) => {
    try {
        const { code, planName, originalPrice } = req.body;
        const [coupons] = await db.query('SELECT * FROM coupons WHERE code = ? AND is_active = TRUE', [code.toUpperCase()]);
        if (coupons.length === 0) {
            return res.json({ success: false, message: 'Geçersiz veya aktif olmayan kupon kodu.' });
        }
        const coupon = coupons[0];
        if (coupon.applicable_plan !== 'Tümü' && coupon.applicable_plan !== planName) {
            return res.json({ success: false, message: `Bu kupon kodu "${coupon.applicable_plan}" için geçerlidir.` });
        }
        const discountAmount = originalPrice * (coupon.discount_percentage / 100);
        const newPrice = originalPrice - discountAmount;
        res.json({
            success: true,
            message: 'Kupon başarıyla uygulandı!',
            newPrice: newPrice,
            discountAmount: discountAmount
        });
    } catch (error) {
        console.error('Kupon uygulama hatası:', error);
        res.status(500).json({ success: false, message: 'Sunucu hatası oluştu.' });
    }
});

/**
 * @description Ödeme işlemini başlatır. Kullanıcı girdilerini doğrular, bilgileri session'a kaydeder ve Iyzico ödeme formunu başlatır.
 * @description Initiates the payment process. It validates user inputs, saves the information to the session, and initializes the Iyzico payment form.
 */
app.post('/odeme',
    // 1. Adım: Girdileri doğrula ve temizle (Sanitize)
    body('buyer_email').isEmail().withMessage('Lütfen geçerli bir e-posta adresi girin.').normalizeEmail(),
    body('buyer_phone').isMobilePhone('tr-TR').withMessage('Lütfen geçerli bir telefon numarası girin (Örn: 5xxxxxxxxx).'),
    body('buyer_name').trim().notEmpty().withMessage('Ad Soyad alanı boş bırakılamaz.'),
    body('buyer_address').trim().notEmpty().withMessage('Adres alanı boş bırakılamaz.'),
    body('g-recaptcha-response').notEmpty().withMessage('Lütfen reCAPTCHA doğrulamasını tamamlayın.'),

    async (req, res) => {
        // 2. Adım: Doğrulama sonuçlarını kontrol et
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                status: 'validation_error',
                errors: errors.array()
            });
        }

        // 3. Adım: reCAPTCHA token'ını Google'a gönderip doğrulama
        const recaptchaToken = req.body['g-recaptcha-response'];
        try {
            const recaptchaResponse = await axios.post(
                'https://www.google.com/recaptcha/api/siteverify',
                null,
                {
                    params: {
                        secret: process.env.RECAPTCHA_SECRET_KEY,
                        response: recaptchaToken
                    }
                }
            );

            if (!recaptchaResponse.data.success) {
                return res.status(400).json({
                    status: 'fail',
                    errorMessage: 'reCAPTCHA doğrulaması başarısız oldu. Lütfen tekrar deneyin.'
                });
            }
        } catch (error) {
            console.error('reCAPTCHA doğrulama hatası:', error);
            return res.status(500).json({
                status: 'fail',
                errorMessage: 'reCAPTCHA doğrulaması sırasında bir hata oluştu.'
            });
        }

        // 4. Adım: Formdan gelen verileri al
        const { planAdi, planFiyati, buyer_name, buyer_email, buyer_phone, buyer_address } = req.body;

        req.session.paymentDetails = {
            planAdi,
            planFiyati,
            buyerName: buyer_name,
            buyerEmail: buyer_email,
            buyerPhone: buyer_phone,
            buyerAddress: buyer_address
        };

        const nameParts = buyer_name.trim().split(' ');
        const name = nameParts.slice(0, -1).join(' ');
        const surname = nameParts.length > 1 ? nameParts.slice(-1).join(' ') : nameParts[0];

        const conversationId = crypto.randomBytes(16).toString('hex');

        const request = {
            locale: Iyzipay.LOCALE.TR,
            conversationId,
            price: planFiyati,
            paidPrice: planFiyati,
            currency: Iyzipay.CURRENCY.TRY,
            basketId: 'B67832',
            paymentGroup: Iyzipay.PAYMENT_GROUP.PRODUCT,
            callbackUrl: `https://localhost:${PORT}/odeme-sonucu`,
            enabledInstallments: [2, 3, 6, 9],
            buyer: {
                id: 'BY' + crypto.randomBytes(8).toString('hex'),
                name,
                surname,
                gsmNumber: buyer_phone,
                email: buyer_email,
                identityNumber: '74300864791',
                ip: req.ip,
                registrationAddress: buyer_address,
                city: 'Istanbul',
                country: 'Turkey',
                zipCode: '34732'
            },
            shippingAddress: {
                contactName: buyer_name,
                city: 'Istanbul',
                country: 'Turkey',
                address: buyer_address,
                zipCode: '34732'
            },
            billingAddress: {
                contactName: buyer_name,
                city: 'Istanbul',
                country: 'Turkey',
                address: buyer_address,
                zipCode: '34732'
            },
            basketItems: [{
                id: 'BI101',
                name: planAdi,
                category1: 'Danışmanlık',
                itemType: Iyzipay.BASKET_ITEM_TYPE.VIRTUAL,
                price: planFiyati
            }]
        };

        iyzipay.checkoutFormInitialize.create(request, (err, result) => {
            if (err || result.status !== 'success') {
                console.error('iyzico Hata:', err || result.errorMessage);
                return res.status(500).json({
                    status: 'failure',
                    errorMessage: err ? err.message : result.errorMessage
                });
            }

            res.json({
                status: 'success',
                checkoutFormContent: result.checkoutFormContent
            });
        });
    }
);


/**
 * @description Iyzico'dan gelen ödeme sonucunu işler. Token'ı doğrular, session'daki verilerle karşılaştırır, başarılıysa veritabanına kaydeder.
 * @description Handles the payment result from Iyzico. It retrieves the result with the token, validates it against session data, and saves to the database on success.
 */
app.post('/odeme-sonucu', (req, res) => {
    // Iyzico'dan gelen token ile ödeme sonucunu sorgula
    iyzipay.checkoutForm.retrieve({ token: req.body.token }, async (err, result) => {
        
        // 1. İlk hata kontrolü: Iyzico'dan cevap alınabildi mi?
        if (err || !result) {
            console.error('Iyzico retrieve hatası:', err || 'Sonuç objesi alınamadı.');
            return res.render('odeme-sonucu', {
                title: 'Hata',
                status: 'failure',
                message: 'Ödeme sonucunuzu sorgularken bir hata oluştu. Lütfen bizimle iletişime geçin.',
                orderDetails: null
            });
        }

        // 2. Session'dan ödeme detaylarını al ve kontrol et
        const details = req.session.paymentDetails;
        if (!details) {
            console.error('Session hatası: /odeme-sonucu içinde paymentDetails bulunamadı.');
            // Session yoksa bile, ödeme başarılı olmuş olabilir. Kullanıcıya bilgi ver.
            if (result.status === 'success' && result.paymentStatus === 'SUCCESS') {
                 return res.render('odeme-sonucu', {
                    title: 'Ödeme Başarılı',
                    status: 'success',
                    message: 'Ödemeniz başarıyla alındı ancak oturum bilgilerinize ulaşılamadığı için sipariş detayı gösterilemiyor. Siparişiniz işleme alınmıştır.',
                    orderDetails: { paymentId: result.paymentId || 'N/A' }
                });
            }
            return res.render('odeme-sonucu', {
                title: 'Hata',
                status: 'failure',
                message: 'Ödeme oturumunuzun süresi dolmuş veya geçersiz. Lütfen işlemi tekrar başlatın.',
                orderDetails: null
            });
        }
        
        // 3. Ödeme durumu kontrolü
        if (result.status === 'success' && result.paymentStatus === 'SUCCESS') {
            try {
                // 4. Veritabanına kaydet
                const sql = 'INSERT INTO payments (payment_id, plan_name, price, buyer_name, buyer_email, buyer_phone, buyer_address, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
                const values = [
                    result.paymentId || 'N/A',
                    details.planAdi,
                    details.planFiyati,
                    details.buyerName,
                    details.buyerEmail,
                    details.buyerPhone,
                    details.buyerAddress,
                    result.paymentStatus
                ];
                await db.execute(sql, values);

                const orderDetails = {
                    paymentId: result.paymentId,
                    buyerName: details.buyerName,
                    planName: details.planAdi,
                    buyerEmail: details.buyerEmail
                };

                // 5. E-posta göndermeyi dene (bu işlem response'u bloklamamalı)
                try {
                    await mailTransporter.sendMail({
                        from: `"Danışmanlık A.Ş." <${process.env.EMAIL_USER}>`,
                        to: orderDetails.buyerEmail,
                        subject: `Siparişiniz Onaylandı! Sipariş No: ${orderDetails.paymentId}`,
                        html: `<h1>Merhaba ${orderDetails.buyerName},</h1><p>Siparişiniz başarıyla alınmış ve onaylanmıştır.</p><p><strong>Sipariş Numaranız:</strong> ${orderDetails.paymentId}</p><p><strong>Satın Alınan Plan:</strong> ${orderDetails.planName}</p><p>Bizi tercih ettiğiniz için teşekkür ederiz!</p>`
                    });
                    console.log(`Başarılı: ${orderDetails.buyerEmail} adresine onay e-postası gönderildi.`);
                } catch (emailError) {
                    // E-posta hatası önemli ama kullanıcıyı durdurmamalı. Sadece logla.
                    console.error(`HATA: ${orderDetails.buyerEmail} adresine e-posta gönderilemedi. Sebep:`, emailError);
                }

                // 6. Session'ı temizle ve kullanıcıya başarı sayfasını göster
                delete req.session.paymentDetails;
                res.render('odeme-sonucu', {
                    title: 'Ödeme Başarılı',
                    status: 'success',
                    message: 'Ödemeniz başarıyla alındı.',
                    orderDetails: orderDetails
                });

            } catch (dbError) {
                // Veritabanı hatası durumunda kullanıcıyı bilgilendir
                console.error('Veritabanı kaydı sırasında hata:', dbError);
                res.render('odeme-sonucu', {
                    title: 'Hata',
                    status: 'failure',
                    message: 'Ödemeniz alındı ancak siparişiniz kaydedilirken teknik bir sorun oluştu. Lütfen bizimle iletişime geçin. Ödeme ID: ' + (result.paymentId || 'N/A'),
                    orderDetails: { paymentId: result.paymentId || 'N/A' }
                });
            }
        } else {
            // 7. Başarısız ödeme durumunu yönet
            res.render('odeme-sonucu', {
                title: 'Ödeme Başarısız',
                status: 'failure',
                message: result.errorMessage || 'Ödeme işlemi sırasında bilinmeyen bir hata oluştu.',
                orderDetails: null
            });
        }
    });
});

// --- ADMIN YÖNLENDİRMELERİ / ADMIN ROUTES ---

/**
 * @description Bir kullanıcının admin yetkilerine sahip olup olmadığını ve giriş yapıp yapmadığını kontrol eden middleware.
 * @description Middleware to check if a user is an authenticated administrator.
 */
const isAdmin = async (req, res, next) => {
    if (!req.session.isAdmin || !req.session.user) {
        return res.redirect(ADMIN_PATH);
    }
    try {
        const userId = req.session.user.id;
        const [users] = await db.query('SELECT is_logged_in FROM users WHERE id = ?', [userId]);
        if (users.length === 0 || !users[0].is_logged_in) {
            return req.session.destroy(() => {
                res.redirect(ADMIN_PATH);
            });
        }
        return next();
    } catch (error) {
        console.error("isAdmin middleware hatası:", error);
        return res.redirect(ADMIN_PATH);
    }
};

/**
 * @description Tarayıcının sayfayı önbelleğe almasını engelleyen cache-control başlıklarını ayarlar.
 * @description Sets cache-control headers to prevent the browser from caching the page.
 */
const preventCache = (req, res, next) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    next();
};

/**
 * @description Admin giriş sayfasını render eder. Eğer kullanıcı zaten giriş yapmışsa, önce oturumu sonlandırır.
 * @description Renders the admin login page. If a user is already logged in, it destroys the session first.
 */

app.get(ADMIN_PATH, async (req, res) => {
    if (req.session.user && req.session.user.id) {
        try {
            await db.query('UPDATE users SET is_logged_in = 0 WHERE id = ?', [req.session.user.id]);
        } catch (error) {
            console.error("Oturum sonlandırma hatası:", error);
        } finally {
            req.session.destroy(() => {
                // GÜNCELLENDİ: Dinamik admin yolunu şablona gönderiyoruz.
                res.render('admin/login', { error: null, adminPath: ADMIN_PATH });
            });
        }
    } else {
        // GÜNCELLENDİ: Dinamik admin yolunu şablona gönderiyoruz.
        res.render('admin/login', { error: null, adminPath: ADMIN_PATH });
    }
});

/**
 * @description Admin giriş formunu işler. Kullanıcı adı ve şifreyi doğrular, başarılıysa session oluşturur ve panele yönlendirir.
 * @description Handles the admin login form. It authenticates username and password, creates a session on success, and redirects to the dashboard.
 */
app.post(ADMIN_PATH, async (req, res) => {
    const { username, password } = req.body;
    try {
        const [users] = await db.query('SELECT * FROM users WHERE username = ?', [username]);
        if (users.length === 0) {
            return res.render('admin/login', { error: 'Kullanıcı adı veya şifre yanlış!' });
        }
        const user = users[0];
        const isPasswordCorrect = await bcrypt.compare(password, user.password);
        if (!isPasswordCorrect) {
            return res.render('admin/login', { error: 'Kullanıcı adı veya şifre yanlış!' });
        }
        if (!user.is_admin) {
            return res.render('admin/login', { error: 'Bu hesaba giriş yetkiniz bulunmamaktadır.' });
        }
        
        await db.query('UPDATE users SET is_logged_in = 1 WHERE id = ?', [user.id]);

        req.session.isAdmin = true;
        req.session.user = { id: user.id, username: user.username };
        res.redirect('/admin/dashboard');
    } catch (error) {
        console.error('Giriş sırasında bir hata oluştu:', error);
        res.status(500).send('Sunucu hatası.');
    }
});

/**
 * @description Admin çıkış işlemini gerçekleştirir. Veritabanında oturum durumunu günceller ve session'ı sonlandırır.
 * @description Handles the admin logout process. It updates the login status in the database and destroys the session.
 */
app.get('/admin/logout', async (req, res) => {
    try {
        if (req.session.user && req.session.user.id) {
            const userId = req.session.user.id;
            await db.query('UPDATE users SET is_logged_in = 0 WHERE id = ?', [userId]);
        }
    } catch (error) {
        console.error("Çıkış yaparken DB güncelleme hatası:", error);
    } finally {
        req.session.destroy((err) => {
            if (err) {
                return console.log(err);
            }
            res.redirect(ADMIN_PATH);
        });
    }
});


/**
 * @description Admin panelinin ana yönlendiricisidir. URL'deki 'view' parametresine göre ilgili veriyi çeker ve ilgili alt şablonu render eder.
 * @description Main router for the admin dashboard. Based on the 'view' query parameter, it fetches the relevant data and renders the corresponding sub-template.
 */
app.get('/admin/dashboard', isAdmin, preventCache, async (req, res) => {
    const view = req.query.view || 'dashboard';
    let data = [];
    let filters = req.query;
    let pagination = {};

    try {
        // Ödemeler görünümü
        if (view === 'payments') {
            const limit = 15; // Sayfa başına gösterilecek kayıt sayısı
            const page = parseInt(req.query.page) || 1;
            const offset = (page - 1) * limit;

            const { name, plan, startDate, endDate, sortBy } = req.query;
            // Sorgunun WHERE koşullarını oluştur
            let sqlConditions = 'FROM payments WHERE 1=1';
            const params = [];

            if (name) {
                sqlConditions += ' AND buyer_name LIKE ?';
                params.push(`%${name}%`);
            }
            if (plan) {
                sqlConditions += ' AND plan_name = ?';
                params.push(plan);
            }
            if (startDate) {
                sqlConditions += ' AND created_at >= ?';
                params.push(startDate);
            }
            if (endDate) {
                sqlConditions += ' AND created_at <= ?';
                params.push(`${endDate} 23:59:59`);
            }

            // Filtrelere uyan toplam kayıt sayısını al
            const countSql = `SELECT COUNT(*) AS total ${sqlConditions}`;
            const [countResult] = await db.query(countSql, params);
            const totalItems = countResult[0].total;
            const totalPages = Math.ceil(totalItems / limit);

            // Sıralama koşulunu belirle
            let orderBy = 'ORDER BY created_at DESC';
            switch (sortBy) {
                case 'date_asc':
                    orderBy = 'ORDER BY created_at ASC';
                    break;
                case 'price_desc':
                    orderBy = 'ORDER BY price DESC';
                    break;
                case 'price_asc':
                    orderBy = 'ORDER BY price ASC';
                    break;
            }
            
            // Sadece mevcut sayfanın verilerini çek
            const dataSql = `SELECT * ${sqlConditions} ${orderBy} LIMIT ? OFFSET ?`;
            [data] = await db.query(dataSql, [...params, limit, offset]);

            // Şablona gönderilecek sayfalama nesnesi
            pagination = {
                currentPage: page,
                totalPages: totalPages,
                totalItems: totalItems,
                limit: limit
            };
        
        // Kuponlar görünümü
        } else if (view === 'coupons') {
            [data] = await db.query('SELECT * FROM coupons ORDER BY created_at DESC');
        
        // E-posta şablonları görünümü
        } else if (view === 'email-templates') {
            [data] = await db.query('SELECT * FROM email_templates ORDER BY created_at DESC');
        
        // Şablon düzenleme görünümü
        } else if (view === 'edit-template') {
            const { id } = req.query;
            const [templates] = await db.query('SELECT * FROM email_templates WHERE id = ?', [id]);
            if (templates.length > 0) {
                data = templates[0];
            }

        // Yeni kampanya görünümü
        }  else if (view === 'new-campaign') {
    // Mevcut şablonları çekme kodunuz
    [data] = await db.query('SELECT * FROM email_templates ORDER BY name ASC');

    // YENİ EKLENECEK KOD: Müşteri sayılarını çek
    const [counts] = await db.query(`
        SELECT plan_name, COUNT(DISTINCT buyer_email) as count 
        FROM payments GROUP BY plan_name
    `);
    const [total] = await db.query(`SELECT COUNT(DISTINCT buyer_email) as count FROM payments`);

    const planCounts = { all: total[0].count };
    counts.forEach(row => {
        planCounts[row.plan_name] = row.count;
    });
    // planCounts objesi { all: 50, 'Temel Plan': 20, ... } gibi olacak
    
    // Render fonksiyonuna planCounts'u ekleyin
    res.render('admin/dashboard', {
        user: req.session.user,
        view: view,
        data: data,
        template: data, // veya sadece data
        planCounts: planCounts, // YENİ EKLENEN VERİ
        filters: req.query,
        pagination: {}
    });
    return; // Bu return önemli, alttaki genel render'ı engeller


        // Mesajlar görünümü
        } else if (view === 'messages') {
            const limit = 15;
            const page = parseInt(req.query.page) || 1;
            const offset = (page - 1) * limit;
            const { query, status, startDate, endDate } = req.query;
            let filterConditions = '';
            const params = [];
            if (query) {
                filterConditions += ' AND (name LIKE ? OR email LIKE ?)';
                params.push(`%${query}%`, `%${query}%`);
            }
            if (status === 'read') {
                filterConditions += ' AND is_read = TRUE';
            } else if (status === 'unread') {
                filterConditions += ' AND is_read = FALSE';
            }
            if (startDate) {
                filterConditions += ' AND created_at >= ?';
                params.push(startDate);
            }
            if (endDate) {
                filterConditions += ' AND created_at <= ?';
                params.push(`${endDate} 23:59:59`);
            }
            const countSql = `SELECT COUNT(*) AS total FROM messages WHERE 1=1 ${filterConditions}`;
            const [countResult] = await db.query(countSql, params);
            const totalMessages = countResult[0].total;
            const totalPages = Math.ceil(totalMessages / limit);
            const dataSql = `SELECT * FROM messages WHERE 1=1 ${filterConditions} ORDER BY is_read ASC, created_at DESC LIMIT ? OFFSET ?`;
            [data] = await db.query(dataSql, [...params, limit, offset]);
            pagination = {
                currentPage: page,
                totalPages: totalPages,
                totalMessages: totalMessages,
                limit: limit
            };
        }

        res.render('admin/dashboard', {
            user: req.session.user,
            view: view,
            data: data,
            filters: filters,
            template: data,
            pagination: pagination
        });

    } catch (error) {
        console.error(`Hata (${view}):`, error);
        res.status(500).send('Veri çekilirken bir sunucu hatası oluştu.');
    }
});

/**
 * @description Seçilen mesajları toplu olarak siler.
 * @description Deletes selected messages in bulk.
 */
app.post('/admin/messages/delete-selected', isAdmin, async (req, res) => {
    try {
        const { messageIds } = req.body;
        if (!messageIds || messageIds.length === 0) {
            // Hiçbir mesaj seçilmediyse ana sayfaya yönlendir.
            return res.redirect('/admin/dashboard?view=messages');
        }

        // Gelen ID'lerin her zaman bir dizi olmasını sağla
        const idsToDelete = Array.isArray(messageIds) ? messageIds : [messageIds];

        const sql = 'DELETE FROM messages WHERE id IN (?)';
        await db.query(sql, [idsToDelete]);
        
        res.redirect('/admin/dashboard?view=messages&status=deleted');
    } catch (error) {
        console.error('Toplu mesaj silinirken hata:', error);
        res.status(500).send('Mesajlar silinirken bir hata oluştu.');
    }
});

/**
 * @description Belirli bir mesajı 'okundu' olarak işaretler.
 * @description Marks a specific message as 'read'.
 */
app.post('/admin/messages/mark-as-read/:id', isAdmin, async (req, res) => {
    try {
        await db.execute('UPDATE messages SET is_read = TRUE WHERE id = ?', [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        console.error('Mesaj okundu olarak işaretlenirken hata:', error);
        res.status(500).json({ success: false });
    }
});

/**
 * @description Yeni bir kupon kodu oluşturur. Mükerrer kaydı engeller.
 * @description Creates a new coupon code. Prevents duplicate entries.
 */
app.post('/admin/coupons/add', isAdmin, async (req, res) => {
    try {
        const { code, discount_percentage, applicable_plan } = req.body;
        const couponCode = code.toUpperCase();

        // Kupon kodunun zaten var olup olmadığını kontrol et
        const [existingCoupons] = await db.query('SELECT * FROM coupons WHERE code = ?', [couponCode]);
        
        if (existingCoupons.length > 0) {
            // Eğer kupon varsa, hata mesajıyla geri yönlendir
            return res.redirect('/admin/dashboard?view=coupons&error=duplicate');
        }

        // Eğer kupon yoksa, veritabanına ekle
        await db.execute(
            'INSERT INTO coupons (code, discount_percentage, applicable_plan) VALUES (?, ?, ?)',
            [couponCode, discount_percentage, applicable_plan]
        );
        res.redirect('/admin/dashboard?view=coupons&success=added');

    } catch (error) {
        console.error('Kupon eklenirken hata:', error);
        // Genel bir hata durumunda
        res.redirect('/admin/dashboard?view=coupons&error=server');
    }
});

/**
 * @description Belirli bir kuponu ID'sine göre siler.
 * @description Deletes a specific coupon by its ID.
 */
app.post('/admin/coupons/delete/:id', isAdmin, async (req, res) => {
    try {
        await db.execute('DELETE FROM coupons WHERE id = ?', [req.params.id]);
        res.redirect('/admin/dashboard?view=coupons');
    } catch (error) {
        console.error('Kupon silinirken hata:', error);
        res.status(500).send('Kupon silinirken bir hata oluştu.');
    }
});

/**
 * @description Belirli bir mesajı ID'sine göre siler.
 * @description Deletes a specific message by its ID.
 */
app.post('/admin/messages/delete/:id', isAdmin, async (req, res) => {
    try {
        await db.execute('DELETE FROM messages WHERE id = ?', [req.params.id]);
        res.redirect('/admin/dashboard?view=messages');
    } catch (error) {
        console.error('Mesaj silinirken hata:', error);
        res.status(500).send('Mesaj silinirken bir hata oluştu.');
    }
});

/**
 * @description Yeni bir e-posta şablonu oluşturur.
 * @description Creates a new email template.
 */
app.post('/admin/email/add', isAdmin, async (req, res) => {
    // 1. ADIM: Gelen JSON verisinden "base_template" alanını da al.
    const { name, subject, body, base_template } = req.body;

    // Güvenlik için basit bir doğrulama
    if (!name || !subject || !body || !base_template) {
        return res.status(400).json({ message: 'Eksik bilgi gönderildi.' });
    }

    try {
        // 2. ADIM: SQL sorgusuna "base_template" kolonunu ekle.
        const query = 'INSERT INTO email_templates (name, subject, body, base_template, created_at) VALUES (?, ?, ?, ?, NOW())';
        
        // 3. ADIM: Sorguya "base_template" değerini de gönder.
        await db.execute(query, [name, subject, body, base_template]);

        // Başarılı olursa JSON yanıtı gönder (fetch ile istek attığımız için)
        res.status(200).json({ success: true, message: 'Şablon başarıyla kaydedildi.' });

    } catch (error) {
        console.error('E-posta şablonu kaydetme hatası:', error);
        res.status(500).json({ message: 'Veritabanı hatası oluştu.' });
    }
});

/**
 * @description Mevcut bir e-posta şablonunu ID'sine göre günceller.
 * @description Updates an existing email template by its ID.
 */
app.post('/admin/email/edit/:id', isAdmin, async (req, res) => {
    const { id } = req.params;
    // 1. ADIM: Gelen JSON verisinden tüm alanları al.
    const { name, subject, body, base_template } = req.body;

    // Güvenlik için basit bir doğrulama
    if (!name || !subject || !body || !base_template) {
        return res.status(400).json({ message: 'Eksik bilgi gönderildi.' });
    }

    try {
        // 2. ADIM: UPDATE sorgusunu tüm alanları içerecek şekilde güncelle.
        const query = 'UPDATE email_templates SET name = ?, subject = ?, body = ?, base_template = ? WHERE id = ?';
        
        // 3. ADIM: Sorguya tüm değerleri gönder.
        await db.execute(query, [name, subject, body, base_template, id]);

        // Başarılı olursa JSON yanıtı gönder.
        res.status(200).json({ success: true, message: 'Şablon başarıyla güncellendi.' });

    } catch (error) {
        console.error('E-posta şablonu güncelleme hatası:', error);
        res.status(500).json({ message: 'Veritabanı hatası oluştu.' });
    }
});


/**
 * @description Belirli bir e-posta şablonunu ID'sine göre siler.
 * @description Deletes a specific email template by its ID.
 */
app.post('/admin/email/delete/:id', isAdmin, async (req, res) => {
    await db.execute('DELETE FROM email_templates WHERE id = ?', [req.params.id]);
    res.redirect('/admin/dashboard?view=email-templates&status=deleted');
});

/**
 * @description Seçilen şablonu kullanarak bir e-posta kampanyası gönderir. Alıcı grubunu (tümü veya belirli bir plan) belirler.
 * @description Sends an email campaign using a selected template. It determines the recipient group (all or a specific plan).
 */
app.post('/admin/email/send', isAdmin, async (req, res) => {
    const { templateId, recipientGroup } = req.body;
    if (!templateId || !recipientGroup) return res.redirect('/admin/dashboard?view=new-campaign&status=error&message=Lütfen+bir+şablon+ve+alıcı+grubu+seçin.');
    try {
        const [templates] = await db.query('SELECT * FROM email_templates WHERE id = ?', [templateId]);
        if (templates.length === 0) return res.redirect('/admin/dashboard?view=new-campaign&status=error&message=Seçilen+şablon+bulunamadı.');
        
        let customers;
        if (recipientGroup === 'all') {
            [customers] = await db.query('SELECT DISTINCT buyer_email FROM payments');
        } else {
            [customers] = await db.query('SELECT DISTINCT buyer_email FROM payments WHERE plan_name = ?', [recipientGroup]);
        }
        if (customers.length === 0) return res.redirect(`/admin/dashboard?view=new-campaign&status=error&message=Seçtiğiniz+gruba+ait+müşteri+bulunamadı.`);
        
        const aliciListesi = customers.map(c => c.buyer_email);
        console.log(`${aliciListesi.length} adet e-posta gönderilecek:`, aliciListesi);

        res.redirect(`/admin/dashboard?view=new-campaign&status=success&count=${aliciListesi.length}`);
    } catch (error) {
        console.error('E-posta gönderim hatası:', error);
        res.redirect('/admin/dashboard?view=new-campaign&status=error&message=Bir+sunucu+hatası+oluştu.');
    }
});

// --- SUNUCUYU BAŞLATMA / START SERVER ---

/**
 * @description Express sunucusunu belirtilen portta dinlemeye başlar.
 * @description Starts the Express server and listens on the specified port.
 */
try {
    // Kendi kendine imzalanmış (self-signed) sertifika dosyalarını oku
    // Read self-signed certificate files
    const options = {
        key: fs.readFileSync(path.join(__dirname, 'key.pem')),
        cert: fs.readFileSync(path.join(__dirname, 'cert.pem'))
    };

    // HTTPS sunucusunu oluştur ve başlat
    // Create and start the HTTPS server
    https.createServer(options, app).listen(PORT, () => {
        console.log(`✅ Sunucu HTTPS olarak https://localhost:${PORT} adresinde çalışıyor.`);
    });

} catch (error) {
    // Sertifika dosyaları bulunamazsa, standart HTTP sunucusu olarak başlat
    // If certificate files are not found, start as a standard HTTP server
    console.warn('⚠️ Sertifika dosyaları (key.pem, cert.pem) bulunamadı. Sunucu HTTP olarak başlatılıyor.');
    app.listen(PORT, () => {
        console.log(`Sunucu HTTP olarak http://localhost:${PORT} adresinde çalışıyor.`);
    });
}
