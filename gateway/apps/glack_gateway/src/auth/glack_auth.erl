-module(glack_auth).

-include("glack.hrl").

-export([register/3, login/2, logout/1, validate_session/1]).
-export([get_session_from_req/1, require_auth/2, is_admin/1]).

%% Register a new user
register(Username, Password, DisplayName) ->
    %% Check if username already exists
    case glack_db_user:find_by_username(Username) of
        {ok, _} ->
            {error, username_taken};
        {error, not_found} ->
            %% Hash password and create user
            PasswordHash = glack_password:hash(Password),
            case glack_db_user:create(Username, DisplayName, PasswordHash) of
                {ok, UserId} ->
                    %% Create session
                    {ok, SessionId, ExpiresAt} = glack_db_session:create(UserId),
                    {ok, User} = glack_db_user:find_by_id(UserId),
                    {ok, User, SessionId, ExpiresAt};
                {error, _} = Error ->
                    Error
            end
    end.

%% Login a user
login(Username, Password) ->
    case glack_db_user:find_by_username(Username) of
        {ok, User} ->
            case glack_password:verify(Password, User#user.password_hash) of
                true ->
                    {ok, SessionId, ExpiresAt} = glack_db_session:create(User#user.id),
                    {ok, User, SessionId, ExpiresAt};
                false ->
                    {error, invalid_credentials}
            end;
        {error, not_found} ->
            {error, invalid_credentials}
    end.

%% Logout a user (invalidate session)
logout(SessionId) ->
    glack_db_session:delete(SessionId).

%% Validate a session token
validate_session(SessionId) ->
    case glack_db_session:find_by_id(SessionId) of
        {ok, Session} ->
            case glack_db_session:is_valid(Session) of
                true ->
                    case glack_db_user:find_by_id(Session#session.user_id) of
                        {ok, User} -> {ok, User, Session};
                        {error, _} -> {error, invalid_session}
                    end;
                false ->
                    glack_db_session:delete(SessionId),
                    {error, session_expired}
            end;
        {error, not_found} ->
            {error, invalid_session}
    end.

%% Extract session from request (Authorization header or cookie)
get_session_from_req(Req) ->
    case cowboy_req:header(<<"authorization">>, Req) of
        <<"Bearer ", Token/binary>> ->
            {ok, Token};
        _ ->
            case cowboy_req:parse_cookies(Req) of
                Cookies ->
                    case lists:keyfind(<<"session">>, 1, Cookies) of
                        {_, Token} -> {ok, Token};
                        false -> {error, no_session}
                    end
            end
    end.

%% Middleware-style auth check, calls Fun with User if authenticated
require_auth(Req, Fun) ->
    case get_session_from_req(Req) of
        {ok, SessionId} ->
            case validate_session(SessionId) of
                {ok, User, _Session} ->
                    Fun(User);
                {error, Reason} ->
                    {error, Reason, Req}
            end;
        {error, no_session} ->
            {error, unauthorized, Req}
    end.

is_admin(#user{is_admin = 1}) ->
    true;
is_admin(_) ->
    false.
