import { ExternalLink } from 'lucide-react';

const carrierSupport = 'https://support.huawei.com/carrierindex/en/anony/index.html';
const wirelessDocs = 'https://info.support.huawei.com/wireless/wirelessdoc/index_en.html';
const topics = [
  { group: '5G RAN', title: '5G RAN 7.1', text: 'Danh mục tài liệu tính năng 5G FDD và TDD.', href: wirelessDocs },
  { group: 'LTE / NB-IoT', title: 'eRAN 19.1', text: 'Tài liệu tính năng LTE FDD, TDD và NB-IoT.', href: wirelessDocs },
  { group: 'Mạng vô tuyến', title: 'SingleRAN', text: 'Tổng quan SuperUplink, CloudAIR và lộ trình NSA → SA.', href: 'https://carrier.huawei.com/en/products/wireless-network/singleran' },
] as const;

export function HuaweiSupport() {
  return (
    <section className="dashboard-panel dashboard-config-callout" aria-labelledby="huawei-support-heading">
      <div>
        <div className="dashboard-panel-heading"><h2 id="huawei-support-heading">Tài liệu chính thức Huawei</h2></div>
        <p>Tra 5G RAN, LTE/eRAN, thiết bị trạm và hệ thống quản lý mạng.</p>
        <p className="huawei-local-note">Lưu PDF vào <code>F:\Library\Huawei</code> để đọc và tìm kiếm trong DocAtlas.</p>
      </div>
      <div className="config-links huawei-source-links">
        <a href={carrierSupport} target="_blank" rel="noopener noreferrer">Huawei Carrier Support <ExternalLink aria-hidden /></a>
        <a href={wirelessDocs} target="_blank" rel="noopener noreferrer">Tài liệu Wireless <ExternalLink aria-hidden /></a>
      </div>
    </section>
  );
}

export function HuaweiTopics() {
  return (
    <section className="dashboard-technology" aria-labelledby="huawei-topics-heading">
      <h2 id="huawei-topics-heading">Chủ đề Huawei</h2>
      <div className="dashboard-tech-grid">
        {topics.map((topic) => (
          <article key={topic.title} className="dashboard-panel dashboard-topic">
            <span className="dashboard-topic-label">{topic.group}</span>
            <h3>{topic.title}</h3>
            <p>{topic.text}</p>
            <a className="config-original" href={topic.href} target="_blank" rel="noopener noreferrer">
              Xem trên Huawei <ExternalLink aria-hidden />
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}
