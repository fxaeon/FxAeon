import Link from 'next/link';
import DocsIcon from './DocsIcon';
import styles from './Docs.module.css';

type Topic = { id: string; group: string; title: string; description: string };

export default function DocsTopicIndex({ topics, href }: { topics: readonly Topic[]; href: (id: string) => string }) {
  return <div className={styles.topicIndex}>
    {Array.from(new Set(topics.map(topic => topic.group)), group => (
      <section key={group}>
        <h2>{group}</h2>
        <div className={styles.topicList}>
          {topics.filter(topic => topic.group === group).map(topic => (
            <Link key={topic.id} href={href(topic.id)}>
              <span><strong>{topic.title}</strong><small>{topic.description}</small></span>
              <DocsIcon name="ArrowRight" />
            </Link>
          ))}
        </div>
      </section>
    ))}
  </div>;
}
