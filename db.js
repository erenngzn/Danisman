// Gerekli mysql2 paketini import ediyoruz.
const mysql = require('mysql2');

// Veritabanı bağlantı havuzu (connection pool) oluşturuyoruz.
// Bu, bağlantıları daha verimli yönetmemizi sağlar.
const pool = mysql.createPool({
    host: 'localhost',      // Veritabanı sunucunuzun adresi (XAMPP için genellikle 'localhost')
    user: 'root',           // MySQL kullanıcı adınız (XAMPP için varsayılan 'root')
    password: '',            // MySQL şifreniz (XAMPP için varsayılan olarak boştur)
    database: 'danismanlik_db' // Oluşturduğumuz veritabanının adı
});

// Oluşturduğumuz bağlantı havuzunu projenin diğer dosyalarında kullanabilmek için export ediyoruz.
// 'promise()' fonksiyonu, modern async/await yapısını kullanabilmemizi sağlar.
module.exports = pool.promise();
