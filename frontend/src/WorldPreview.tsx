import { CalendarClock, Clapperboard, Clock, Languages, UserCheck } from 'lucide-react';
import './WorldPreview.css';

const posts = [
  [
    'Alex Morgan',
    'India',
    'Interstellar',
    'Sci-fi',
    'Tonight at 8',
    'Who wants to rewatch Interstellar with me?',
  ],
  [
    'Sarah Williams',
    'United Kingdom',
    'The Dark Knight',
    'Action',
    'Tomorrow at 7',
    'Any Batman fans up for a movie night?',
  ],
  [
    'Daniel Carter',
    'United States',
    'Fight Club',
    'Drama',
    'Friday at 9',
    'First time watching Fight Club. Who’s in?',
  ],
];

export function WorldPreview() {
  return (
    <div className="l-new-art l-world-art" aria-label="Example discovery posts">
      {posts.map(([name, country, title, genre, time, message], index) => (
        <article className="l-world-post" key={title}>
          <span className="l-world-avatar" aria-hidden="true">
            {name
              .split(' ')
              .map((word) => word[0])
              .join('')}
          </span>
          <div className="l-world-post-body">
            <div className="l-world-post-head">
              <div>
                <strong>{name}</strong>
                <small>Online · {country}</small>
              </div>
              <span className="l-world-time">
                <Clock size={14} />
                {11 - index}h left
              </span>
            </div>
            <p>{message}</p>
            <div className="l-world-post-foot">
              <div className="preview-info">
                <span className="l-world-movie">
                  <Clapperboard size={14} />
                  {title}
                </span>
                <div className="preview-meta">
                  <span>{genre}</span>
                  <span>
                    <Languages size={14} />
                    English
                  </span>
                  <span>
                    <CalendarClock size={14} />
                    {time}
                  </span>
                </div>
              </div>
              {index === posts.length - 1 ? (
                <span className="preview-connected">
                  <UserCheck size={15} aria-hidden="true" /> Connected
                </span>
              ) : (
                <span className="l-world-interest">I'm Interested</span>
              )}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
