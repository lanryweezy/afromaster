import React from 'react';
import { useAppContext } from '../contexts/AppContext';
import TrackCard from '../components/TrackCard';
import Button from '../components/Button';
import { AppPage } from '../types';
import { IconUpload, IconMusicNote } from '../constants';
import vinylLatheImg from '../src/assets/images/vinyl-lathe.webp';

const UserDashboardPage: React.FC = () => {
  const { userProjects, setCurrentPage, user } = useAppContext();

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-heading font-bold text-[#141413]">
            Library
          </h1>
          {user && (
            <p className="text-xs font-mono text-stone-500 mt-1">
              {user.name} · {user.credits} {user.credits === 1 ? 'credit' : 'credits'}
            </p>
          )}
        </div>

        <Button
          variant="primary"
          onClick={() => setCurrentPage(AppPage.UPLOAD)}
          leftIcon={<IconUpload className="w-4 h-4" />}
        >
          New Master
        </Button>
      </div>

      {userProjects.length === 0 ? (
        <div className="studio-panel rounded-xl overflow-hidden grid md:grid-cols-12">
          <div className="md:col-span-5 relative min-h-[200px] bg-surface">
            <img
              src={vinylLatheImg}
              alt="Vinyl mastering needle"
              className="absolute inset-0 w-full h-full object-cover"
            />
          </div>
          <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-center items-start text-left">
            <div className="w-10 h-10 rounded-lg bg-surface border border-hairline flex items-center justify-center mb-4 text-[#141413]">
              <IconMusicNote className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-heading font-semibold text-[#141413] mb-2">
              No mastered tracks yet
            </h2>
            <p className="text-sm text-stone-600 mb-6">
              Your mastered songs and saved presets will appear here.
            </p>
            <Button
              variant="primary"
              onClick={() => setCurrentPage(AppPage.UPLOAD)}
              leftIcon={<IconUpload className="w-4 h-4" />}
            >
              Open Studio
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {userProjects.map((track) => (
            <TrackCard key={track.id} track={track} />
          ))}
        </div>
      )}
    </div>
  );
};

export default UserDashboardPage;
