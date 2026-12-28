import { Link } from 'react-router';
import { useGym } from '@/gym/GymProvider';
import { describeItem, restNote } from '@/gym/labels';
import { type Weekday, WEEKDAYS, weekdayOf } from '@/gym/plan';
import type { Session } from '@/gym/types';
import { useToday } from '@/gym/useToday';
import { Screen } from '@/screens/Screen';
import { Icon } from '@/ui/icons';

export function TodayScreen() {
  const { week, sessions } = useGym();
  const today = useToday();
  const weekday = weekdayOf(today);
  const sessionOf = (day: Weekday) => sessions.find((session) => session.id === week[day]);
  const session = sessionOf(weekday);
  const date = today.toLocaleDateString('es', { day: 'numeric', month: 'long' });

  const settings = (
    <Link className="round" to="/ajustes" aria-label="Ajustes">
      <Icon name="navAjustes" />
    </Link>
  );

  return (
    <Screen title="Hoy" aside={settings}>
      <p className="date">
        {WEEKDAYS[weekday - 1]!.name}, {date}
      </p>
      <ul className="week" aria-label="Tu semana">
        {WEEKDAYS.map((day) => {
          const planned = sessionOf(day.weekday);
          const now = day.weekday === weekday;
          return (
            <li key={day.weekday} aria-current={now ? 'date' : undefined}>
              <i
                className={planned ? 'planned' : undefined}
                role="img"
                aria-label={`${day.name}${now ? ', hoy' : ''}: ${planned?.name ?? 'descanso'}`}
              />
              <span aria-hidden="true">{day.short}</span>
            </li>
          );
        })}
      </ul>
      {!Object.keys(week).length ? (
        <div className="card">
          <p>Todavía no has puesto sesiones en tu semana.</p>
          <Link className="button large" to="/rutina">
            Armar mi rutina
          </Link>
        </div>
      ) : session ? (
        <Planned session={session} weekday={weekday} />
      ) : (
        <div className="card">
          <h2>Descanso</h2>
          <p className="muted">Hoy no toca entrenar.</p>
        </div>
      )}
    </Screen>
  );
}

function Planned({ session, weekday }: { session: Session; weekday: Weekday }) {
  const { exercises } = useGym();

  return (
    <div className="card">
      <div className="title-line">
        <h2 className="name">{session.name}</h2>
        {session.optional && <span className="muted">Opcional</span>}
      </div>
      {session.items.length ? (
        <ul className="rows" aria-label="Ejercicios de hoy">
          {session.items.map((item) => {
            const exercise = exercises.find((e) => e.id === item.exerciseId);
            if (!exercise) return null;
            return (
              <li key={item.id}>
                <span className="what">
                  <span className="name">{exercise.name}</span>
                  <small>
                    {describeItem(item, exercise)}
                    {restNote(item.restSeconds)}
                  </small>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty none">Todavía no tiene ejercicios.</p>
      )}
      <Link className="button secondary large" to={`/rutina/${session.id}?dia=${weekday}`}>
        Editar sesión
      </Link>
    </div>
  );
}
