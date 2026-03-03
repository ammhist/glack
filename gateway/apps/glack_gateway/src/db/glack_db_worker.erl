-module(glack_db_worker).
-behaviour(gen_server).
-behaviour(poolboy_worker).

-export([start_link/1]).
-export([init/1, handle_call/3, handle_cast/2, handle_info/2, terminate/2]).

-record(state, {conn}).

start_link(Args) ->
    gen_server:start_link(?MODULE, Args, []).

init(Args) ->
    DbPath = proplists:get_value(db_path, Args),
    {ok, Conn} = esqlite3:open(DbPath),
    %% Enable foreign keys and WAL mode
    esqlite3:q(Conn, "PRAGMA foreign_keys = ON"),
    esqlite3:q(Conn, "PRAGMA journal_mode = WAL"),
    {ok, #state{conn = Conn}}.

handle_call({query, Sql, Params}, _From, #state{conn = Conn} = State) ->
    Result = do_query(Sql, Params, Conn),
    {reply, Result, State};

handle_call({query, Sql, Params, _Opts}, _From, #state{conn = Conn} = State) ->
    Result = do_query(Sql, Params, Conn),
    {reply, Result, State};

handle_call({execute, Sql, Params}, _From, #state{conn = Conn} = State) ->
    Result = do_execute(Sql, Params, Conn),
    {reply, Result, State};

handle_call({execute, Sql, Params, _Opts}, _From, #state{conn = Conn} = State) ->
    Result = do_execute(Sql, Params, Conn),
    {reply, Result, State}.

handle_cast(_Msg, State) ->
    {noreply, State}.

handle_info(_Info, State) ->
    {noreply, State}.

terminate(_Reason, #state{conn = Conn}) ->
    esqlite3:close(Conn),
    ok.

%% Internal functions

do_query(Sql, Params, Conn) ->
    case esqlite3:q(Conn, Sql, Params) of
        {ok, Rows} ->
            {ok, Rows};
        Rows when is_list(Rows) ->
            {ok, Rows};
        {error, Reason} ->
            {error, Reason}
    end.

do_execute(Sql, Params, Conn) ->
    case esqlite3:q(Conn, Sql, Params) of
        {ok, _} -> ok;
        [] -> ok;
        {error, Reason} -> {error, Reason};
        _ -> ok
    end.
