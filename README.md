# Moment–Eğrilik Programı

Dikdörtgen betonarme kesitlerin **moment–eğrilik ilişkisini** tarayıcıda hesaplayan web uygulaması. Sargılı ve
sargısız beton için Mander modeli (TBDY 2018 Ek 5A), donatı çeliği için TBDY 2018 Denk. (5A.7) kullanılır.

**Hazırlayan:** Tolga Yılmaz

> **Önemli:** Program öğretim amaçlıdır. Sonuçlar bir inşaat mühendisi tarafından kontrol edilmeden
> tasarımda kullanılmamalıdır.

## Çalıştır

**https://drtolgayilmaz.github.io/Moment-Egrilik/**

Kurulum gerekmez. Hesap tarayıcının içinde yapılır; veri hiçbir sunucuya gönderilmez. Girdiler tarayıcıda
otomatik saklanır.

1. Kesit boyutlarını, net örtüyü ve etriye çapını girin.
2. Donatıyı **Hızlı yerleşim** ile yerleştirin ya da tabloya yazın, Excel'den yapıştırın veya **Excel'den oku** ile alın.
3. Eksenel yükü (basınç +), malzeme ve etriye bilgilerini girin.
4. Eğri, M<sub>maks</sub> ve φ<sub>u</sub> her değişiklikte yenilenir. Sonuç tablosu CSV olarak indirilebilir ya da kopyalanabilir.

Tanımlar ve notasyon uygulamadaki **? Yardım** penceresindedir.

## Özellikler

- Sargılı çekirdek ve sargısız kabuk için ayrı Mander eğrileri; çekmede beton; pekleşmeli çelik ve donatı kopması.
- Eksenel basınç, eksenel çekme ve N = 0; simetrik olmayan donatı.
- Eğrilik kapasitesi φ<sub>u</sub>: TBDY 2018 Göçmenin Önlenmesi sınırları (5.8.1.1), beton ya da çelik.
- Merkezî basınç ve çekme kapasitesi; 0,40A<sub>c</sub>f<sub>ck</sub> ve dayanım kaybı uyarıları.
- Donatı sınıfları B420C, B500C, S420, S220 (TBDY Tablo 5A.1) ya da özel değerler.
- Hızlı donatı yerleşimi, ölçekli kesit çizimi, etkileşimli grafik, ara değerler ve sonuç tablosu.
- Donatı tablosunu Excel'den okuma ve Excel şablonu.

**Birimler:** girdiler mm, MPa ve kN; sonuçlar kN·m ve rad/m.

## Hesap modeli

- **Kesit:** yükseklik boyunca şeritlere bölünür; düzlem kesit düzlem kalır. Beton net alanla alınır, donatının yerindeki beton düşülür.
- **Sargılı çekirdek:** etriye eksenleri arasındaki b<sub>o</sub> × h<sub>o</sub> bölgesi. k<sub>e</sub>, f<sub>e</sub>, f<sub>cc</sub> ve ε<sub>cc</sub> TBDY 5A.2–5A.5 ile bulunur.
- **Sargısız beton:** 0,0035'e kadar Mander eğrisi, sonra doğrusal azalarak 0,005'te sıfır.
- **Çekmede beton:** f<sub>cr</sub> = 1,1√f<sub>c</sub> (kgf/cm²); ε<sub>cr</sub>'ye kadar parabol, sonra doğrusal azalarak 3ε<sub>cr</sub>'de sıfır.
- **Eğrinin sonu:** çekirdeğin en dış lifi ε<sub>c</sub><sup>(GÖ)</sup> = 0,0035 + 0,04√ω<sub>we</sub> ≤ 0,018 değerine ulaşınca ya da donatı kopunca.
- **φ<sub>u</sub>:** bu beton sınırı ya da en çok çekilen donatıda ε<sub>s</sub> = 0,4ε<sub>su</sub>; hangisi önce gelirse.
- **Moment** kesitin geometrik merkezine göredir.

Kesit modeli, çekmede beton bağıntısı ve tarama yaklaşımı U. Ersoy ve G. Özcebe'nin *Moment–Eğrilik İlişkisi, Sargı
Etkisi* (2001) Excel programından alınmıştır.

## Dosyalar

| Yol | İçerik |
|---|---|
| `index.html` | Sayfa ve Yardım |
| `css/style.css` | Stil |
| `js/model.js` | Hesap motoru |
| `js/app.js` | Arayüz, grafik, kesit çizimi, tablo |
| `js/vendor/` | SheetJS (Excel okuma ve şablon) |

## Lisans

© 2026 Tolga Yılmaz. **Tüm hakları saklıdır.** Kod yalnızca incelenmek üzere yayımlanmıştır; yazılı izin olmadan
kopyalanamaz, değiştirilemez, dağıtılamaz ve kullanılamaz. Web uygulaması yalnızca yukarıdaki adresten
kullanılabilir. Koşullar için [LICENSE](LICENSE) dosyasına bakın.

`js/vendor/xlsx.full.min.js` SheetJS'e aittir ve Apache License 2.0 ile dağıtılır.
