-module(glack_gateway_sup).
-behaviour(supervisor).

-export([start_link/0]).
-export([init/1]).

start_link() ->
    supervisor:start_link({local, ?MODULE}, ?MODULE, []).

init([]) ->
    SupFlags = #{
        strategy => one_for_one,
        intensity => 10,
        period => 10
    },

    Children = [
        %% Presence server - tracks online users
        #{
            id => glack_presence_server,
            start => {glack_presence_server, start_link, []},
            restart => permanent,
            shutdown => 5000,
            type => worker,
            modules => [glack_presence_server]
        }
    ],

    {ok, {SupFlags, Children}}.
