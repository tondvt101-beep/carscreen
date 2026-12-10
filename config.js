/*
 * CarScreen — ไฟล์ตั้งค่า (แก้เฉพาะไฟล์นี้)
 * ดูวิธีสร้าง API key ใน README.md ข้อ 1
 */
window.CARSCREEN_CONFIG = {
  // ใส่ Google Maps API key ระหว่างเครื่องหมายคำพูด เช่น "AIzaSy...."
  // ถ้าเว้นว่างไว้ ส่วนวิดีโอยังใช้ได้ตามปกติ แต่แผนที่จะขึ้นข้อความให้มาแก้ไฟล์นี้
  GOOGLE_MAPS_API_KEY: "AIzaSyA1iQ0sNV62gZGBiRWdqLuvUCJbjU7AwMA",

  // Map ID จาก Google Cloud Console (README ข้อ 1.5)
  // เว้นว่าง = ใช้ "DEMO_MAP_ID" ของ Google ซึ่งใช้ทดสอบได้
  GOOGLE_MAP_ID: "",

  // false = เวลาเดินทางโดยประมาณไม่รวมรถติดสด (Compute Routes Essentials ฟรี 10,000 ครั้ง/เดือน)
  // true  = รวมรถติดสด (นับเป็น Compute Routes Pro ฟรี 5,000 ครั้ง/เดือน)
  ROUTE_TRAFFIC_AWARE: false,

  // ตำแหน่งเริ่มต้นของแผนที่ก่อนได้ GPS ครั้งแรก (กรุงเทพฯ)
  DEFAULT_CENTER: { lat: 13.7563, lng: 100.5018 },
  DEFAULT_ZOOM: 16
};
